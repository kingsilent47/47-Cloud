import {
    S3Client, PutObjectCommand, GetObjectCommand, DeleteObjectCommand,
    DeleteObjectsCommand, CopyObjectCommand, ListObjectsV2Command
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

const SUPABASE_URL = (process.env.SUPABASE_URL || "").trim();
const SUPABASE_ANON_KEY = (process.env.SUPABASE_ANON_KEY || "").trim();
const SUPABASE_SERVICE_ROLE_KEY = (process.env.SUPABASE_SERVICE_ROLE_KEY || "").trim();
const R2_ACCOUNT_ID = (process.env.R2_ACCOUNT_ID || "").trim();
const R2_ACCESS_KEY_ID = (process.env.R2_ACCESS_KEY_ID || "").trim();
const R2_SECRET_ACCESS_KEY = (process.env.R2_SECRET_ACCESS_KEY || "").trim();
const R2_BUCKET_NAME = (process.env.R2_BUCKET_NAME || "").trim();
const TRASH_PREFIX = "__TRASH__";
const QUOTA_BYTES = 1024 * 1024 * 1024; // 1 GB

function makeClient() {
    return new S3Client({
        region: "auto",
        endpoint: `https://${R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
        credentials: { accessKeyId: R2_ACCESS_KEY_ID, secretAccessKey: R2_SECRET_ACCESS_KEY },
        requestChecksumCalculation: "WHEN_REQUIRED",
        responseChecksumValidation: "WHEN_REQUIRED",
    });
}

async function getCaller(event) {
    const header = event.headers.authorization || event.headers.Authorization || "";
    const token = header.replace(/^Bearer\s+/i, "").trim();
    if (!token) return null;
    const res = await fetch(`${SUPABASE_URL}/auth/v1/user`, { headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${token}` } });
    if (!res.ok) return null;
    return res.json();
}

async function isSharedWith(caller, ownerId, fileName, folderId, token) {
    const folderFilter = folderId ? `folder_id=eq.${folderId}` : "folder_id=is.null";
    const now = new Date().toISOString();
    const orFilter = `(expires_at.is.null,expires_at.gt.${now})`;
    const url = `${SUPABASE_URL}/rest/v1/shared_files?owner_id=eq.${ownerId}&file_name=eq.${encodeURIComponent(fileName)}&shared_with_email=eq.${encodeURIComponent(caller.email)}&${folderFilter}&or=${encodeURIComponent(orFilter)}&select=id`;
    const res = await fetch(url, { headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${token}` } });
    if (!res.ok) return false;
    const rows = await res.json();
    return Array.isArray(rows) && rows.length > 0;
}

async function listAll(s3, Bucket, Prefix) {
    const objects = [];
    let ContinuationToken;
    do {
        const page = await s3.send(new ListObjectsV2Command({ Bucket, Prefix, ContinuationToken }));
        for (const item of page.Contents || []) objects.push(item);
        ContinuationToken = page.IsTruncated ? page.NextContinuationToken : undefined;
    } while (ContinuationToken);
    return objects;
}

async function batchDelete(s3, Bucket, objects) {
    for (let i = 0; i < objects.length; i += 1000) {
        const batch = objects.slice(i, i + 1000).map(o => ({ Key: o.Key }));
        await s3.send(new DeleteObjectsCommand({ Bucket, Delete: { Objects: batch } }));
    }
}

export async function handler(event) {
    if (event.httpMethod !== "POST") return { statusCode: 405, body: JSON.stringify({ error: "Method Not Allowed" }) };

    let payload;
    try { payload = JSON.parse(event.body || "{}"); } catch { return { statusCode: 400, body: JSON.stringify({ error: "Invalid JSON body" }) }; }

    const { action, fileName, userId, folderId, newName, newFolderId, fileSize, share_token, password } = payload;

    // Public download doesn't require auth header, but requires a valid token
    if (action === "public-download") {
        if (!share_token) return { statusCode: 400, body: JSON.stringify({ error: "Missing token" }) };
        const s3 = makeClient();
        const Bucket = R2_BUCKET_NAME;
        const res = await fetch(`${SUPABASE_URL}/rest/v1/shared_files?share_token=eq.${share_token}&select=*`, { headers: { apikey: SUPABASE_ANON_KEY } });
        const shares = await res.json();
        if (!shares || shares.length === 0) return { statusCode: 404, body: JSON.stringify({ error: "Share not found" }) };
        const share = shares[0];
        if (share.expires_at && new Date(share.expires_at).getTime() < Date.now()) return { statusCode: 410, body: JSON.stringify({ error: "Share expired" }) };
        if (share.share_password && share.share_password !== password) return { statusCode: 403, body: JSON.stringify({ error: "Invalid password" }) };
        
        const key = share.folder_id ? `${share.owner_id}/${share.folder_id}/${share.file_name}` : `${share.owner_id}/${share.file_name}`;
        const url = await getSignedUrl(s3, new GetObjectCommand({ Bucket, Key: key, ResponseContentDisposition: `attachment; filename*=UTF-8''${encodeURIComponent(share.file_name)}` }), { expiresIn: 3600 });
        return { statusCode: 200, body: JSON.stringify({ url, fileName: share.file_name }) };
    }

    // All other actions require authentication
    const caller = await getCaller(event);
    if (!caller) return { statusCode: 401, body: JSON.stringify({ error: "Not authenticated" }) };
    if (!action || !userId) return { statusCode: 400, body: JSON.stringify({ error: "Missing action or userId" }) };

    const owns = caller.id === userId;
    const s3 = makeClient();
    const Bucket = R2_BUCKET_NAME;
    const key = folderId ? `${userId}/${folderId}/${fileName}` : `${userId}/${fileName}`;
    const token = (event.headers.authorization || "").replace(/^Bearer\s+/i, "").trim();

    try {
        if (action === "upload") {
            if (!owns || !fileName) return { statusCode: 403, body: JSON.stringify({ error: "Forbidden" }) };
            const size = Number(fileSize) || 0;
            const objects = await listAll(s3, Bucket, `${userId}/`);
            const used = objects.filter(o => !o.Key.includes(`/${TRASH_PREFIX}/`) && !o.Key.includes(`/_versions/`)).reduce((sum, o) => sum + (o.Size || 0), 0);
            if (used + size > QUOTA_BYTES) return { statusCode: 413, body: JSON.stringify({ error: `Storage quota exceeded. You are using ${(used / (1024 * 1024)).toFixed(1)} MB of 1024 MB.` }) };

            // Versioning: If file exists, move to _versions and log it
            const existing = await listAll(s3, Bucket, key);
            if (existing.length > 0) {
                const versionKey = `${userId}/_versions/${fileName}_${Date.now()}`;
                const copySource = `${Bucket}/${key.split("/").map(encodeURIComponent).join("/")}`;
                await s3.send(new CopyObjectCommand({ Bucket, Key: versionKey, CopySource: copySource }));
                await s3.send(new DeleteObjectCommand({ Bucket, Key: key }));
                await fetch(`${SUPABASE_URL}/rest/v1/file_versions`, {
                    method: "POST",
                    headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${token}`, "Content-Type": "application/json", Prefer: "return=minimal" },
                    body: JSON.stringify([{ user_id: userId, file_name: fileName, r2_key: versionKey, size: existing[0].Size || 0 }]),
                }).catch(() => {});
            }

            const url = await getSignedUrl(s3, new PutObjectCommand({ Bucket, Key: key }), { expiresIn: 21600 });
            return { statusCode: 200, body: JSON.stringify({ url, key, method: "PUT" }) };
        }

        if (action === "download") {
            if (!fileName) return { statusCode: 400, body: JSON.stringify({ error: "Missing fileName" }) };
            const allowed = owns || await isSharedWith(caller, userId, fileName, folderId || null, token);
            if (!allowed) return { statusCode: 403, body: JSON.stringify({ error: "Forbidden or share expired" }) };
            if (!owns) {
                await fetch(`${SUPABASE_URL}/rest/v1/audit_log`, { method: "POST", headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${token}`, "Content-Type": "application/json", Prefer: "return=minimal" }, body: JSON.stringify([{ user_id: userId, action: "shared_download", target: fileName, actor_email: caller.email }]) }).catch(() => {});
            }
            const url = await getSignedUrl(s3, new GetObjectCommand({ Bucket, Key: key, ResponseContentDisposition: `attachment; filename*=UTF-8''${encodeURIComponent(fileName)}` }), { expiresIn: 3600 });
            return { statusCode: 200, body: JSON.stringify({ url, method: "GET" }) };
        }

        if (action === "preview") {
            if (!owns || !fileName) return { statusCode: 403, body: JSON.stringify({ error: "Forbidden" }) };
            const url = await getSignedUrl(s3, new GetObjectCommand({ Bucket, Key: key }), { expiresIn: 3600 });
            return { statusCode: 200, body: JSON.stringify({ url, method: "GET" }) };
        }

        if (action === "get-versions") {
            if (!owns || !fileName) return { statusCode: 403, body: JSON.stringify({ error: "Forbidden" }) };
            const { data } = await fetch(`${SUPABASE_URL}/rest/v1/file_versions?user_id=eq.${userId}&file_name=eq.${encodeURIComponent(fileName)}&order=created_at.desc&select=*`, { headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${token}` } }).then(r => r.json());
            return { statusCode: 200, body: JSON.stringify({ versions: data || [] }) };
        }

        if (action === "restore-version") {
            if (!owns || !fileName) return { statusCode: 403, body: JSON.stringify({ error: "Forbidden" }) };
            const { data: version } = await fetch(`${SUPABASE_URL}/rest/v1/file_versions?id=eq.${payload.versionId}&select=*`, { headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${token}` } }).then(r => r.json()).then(r => r[0]);
            if (!version) return { statusCode: 404, body: JSON.stringify({ error: "Version not found" }) };
            
            // Move current to versions
            const existing = await listAll(s3, Bucket, key);
            if (existing.length > 0) {
                const versionKey = `${userId}/_versions/${fileName}_${Date.now()}`;
                const copySource = `${Bucket}/${key.split("/").map(encodeURIComponent).join("/")}`;
                await s3.send(new CopyObjectCommand({ Bucket, Key: versionKey, CopySource: copySource }));
                await s3.send(new DeleteObjectCommand({ Bucket, Key: key }));
                await fetch(`${SUPABASE_URL}/rest/v1/file_versions`, { method: "POST", headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${token}`, "Content-Type": "application/json", Prefer: "return=minimal" }, body: JSON.stringify([{ user_id: userId, file_name: fileName, r2_key: versionKey, size: existing[0].Size || 0 }]) }).catch(() => {});
            }
            // Restore old version
            const copySourceOld = `${Bucket}/${version.r2_key.split("/").map(encodeURIComponent).join("/")}`;
            await s3.send(new CopyObjectCommand({ Bucket, Key: key, CopySource: copySourceOld }));
            return { statusCode: 200, body: JSON.stringify({ success: true }) };
        }

        if (action === "delete") {
            if (!owns || !fileName) return { statusCode: 403, body: JSON.stringify({ error: "Forbidden" }) };
            await s3.send(new DeleteObjectCommand({ Bucket, Key: key }));
            return { statusCode: 200, body: JSON.stringify({ success: true }) };
        }

        if (action === "rename") {
            if (!owns || !fileName || !newName || newName.includes("/")) return { statusCode: 400, body: JSON.stringify({ error: "Invalid rename" }) };
            const newKey = folderId ? `${userId}/${folderId}/${newName}` : `${userId}/${newName}`;
            const copySource = `${Bucket}/${key.split("/").map(encodeURIComponent).join("/")}`;
            await s3.send(new CopyObjectCommand({ Bucket, Key: newKey, CopySource: copySource }));
            await s3.send(new DeleteObjectCommand({ Bucket, Key: key }));
            return { statusCode: 200, body: JSON.stringify({ success: true, key: newKey }) };
        }

        if (action === "move") {
            if (!owns || !fileName) return { statusCode: 403, body: JSON.stringify({ error: "Forbidden" }) };
            const targetFolder = newFolderId === "root" ? null : newFolderId;
            const newKey = targetFolder ? `${userId}/${targetFolder}/${fileName}` : `${userId}/${fileName}`;
            const copySource = `${Bucket}/${key.split("/").map(encodeURIComponent).join("/")}`;
            await s3.send(new CopyObjectCommand({ Bucket, Key: newKey, CopySource: copySource }));
            await s3.send(new DeleteObjectCommand({ Bucket, Key: key }));
            return { statusCode: 200, body: JSON.stringify({ success: true, key: newKey }) };
        }

        if (action === "trash") {
            if (!owns || !fileName) return { statusCode: 403, body: JSON.stringify({ error: "Forbidden" }) };
            const newKey = `${userId}/${TRASH_PREFIX}/${fileName}`;
            const copySource = `${Bucket}/${key.split("/").map(encodeURIComponent).join("/")}`;
            await s3.send(new CopyObjectCommand({ Bucket, Key: newKey, CopySource: copySource }));
            await s3.send(new DeleteObjectCommand({ Bucket, Key: key }));
            return { statusCode: 200, body: JSON.stringify({ success: true, key: newKey }) };
        }

        if (action === "restore") {
            if (!owns || !fileName) return { statusCode: 403, body: JSON.stringify({ error: "Forbidden" }) };
            const oldKey = `${userId}/${TRASH_PREFIX}/${fileName}`;
            const targetFolder = newFolderId === "root" ? null : newFolderId;
            const newKey = targetFolder ? `${userId}/${targetFolder}/${fileName}` : `${userId}/${fileName}`;
            const copySource = `${Bucket}/${oldKey.split("/").map(encodeURIComponent).join("/")}`;
            await s3.send(new CopyObjectCommand({ Bucket, Key: newKey, CopySource: copySource }));
            await s3.send(new DeleteObjectCommand({ Bucket, Key: oldKey }));
            return { statusCode: 200, body: JSON.stringify({ success: true, key: newKey }) };
        }

        if (action === "purge-trash") {
            if (!owns) return { statusCode: 403, body: JSON.stringify({ error: "Forbidden" }) };
            const objects = await listAll(s3, Bucket, `${userId}/${TRASH_PREFIX}/`);
            await batchDelete(s3, Bucket, objects);
            return { statusCode: 200, body: JSON.stringify({ success: true, deleted: objects.length }) };
        }

        if (action === "purge-all") {
            if (!owns) return { statusCode: 403, body: JSON.stringify({ error: "Forbidden" }) };
            const objects = await listAll(s3, Bucket, `${userId}/`);
            await batchDelete(s3, Bucket, objects);
            return { statusCode: 200, body: JSON.stringify({ success: true, deleted: objects.length }) };
        }

        if (action === "delete-account") {
            if (!owns) return { statusCode: 403, body: JSON.stringify({ error: "Forbidden" }) };
            const objects = await listAll(s3, Bucket, `${userId}/`);
            await batchDelete(s3, Bucket, objects);
            const srHeaders = { apikey: SUPABASE_SERVICE_ROLE_KEY, Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`, "Content-Type": "application/json", Prefer: "return=minimal" };
            for (const path of [`shared_files?owner_id=eq.${userId}`, `shared_files?shared_with_email=eq.${encodeURIComponent(caller.email)}`, `folders?user_id=eq.${userId}`, `notifications?user_id=eq.${userId}`, `audit_log?user_id=eq.${userId}`, `file_versions?user_id=eq.${userId}`]) {
                await fetch(`${SUPABASE_URL}/rest/v1/${path}`, { method: "DELETE", headers: srHeaders });
            }
            const delRes = await fetch(`${SUPABASE_URL}/auth/v1/admin/users/${userId}`, { method: "DELETE", headers: { apikey: SUPABASE_SERVICE_ROLE_KEY, Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}` } });
            if (!delRes.ok) return { statusCode: 500, body: JSON.stringify({ error: "Failed to delete auth user" }) };
            return { statusCode: 200, body: JSON.stringify({ success: true }) };
        }

        if (action === "delete-folder") {
            if (!owns || !folderId) return { statusCode: 403, body: JSON.stringify({ error: "Forbidden" }) };
            const objects = await listAll(s3, Bucket, `${userId}/${folderId}/`);
            await batchDelete(s3, Bucket, objects);
            return { statusCode: 200, body: JSON.stringify({ success: true, deleted: objects.length }) };
        }

        if (action === "usage") {
            if (!owns) return { statusCode: 403, body: JSON.stringify({ error: "Forbidden" }) };
            const objects = await listAll(s3, Bucket, `${userId}/`);
            return { statusCode: 200, body: JSON.stringify({ quota: QUOTA_BYTES, objects: objects.filter(o => !o.Key.includes(`/${TRASH_PREFIX}/`) && !o.Key.includes(`/_versions/`)).map(o => ({ name: o.Key.split("/").pop(), size: o.Size || 0 })) }) };
        }

        return { statusCode: 400, body: JSON.stringify({ error: "Invalid action" }) };
    } catch (error) {
        return { statusCode: 500, body: JSON.stringify({ error: error.message }) };
    }
}
