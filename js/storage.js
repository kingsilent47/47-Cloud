import { db } from './config.js';
import { ui } from './ui.js';
import { notifications } from './notifications.js';

const MAX_BYTES = 5 * 1024 * 1024 * 1024;
const QUOTA_BYTES = 1024 * 1024 * 1024;
const TRASH_PREFIX = '__TRASH__';
const THUMB_PREFIX = '_thumbs';

const fileInput = document.getElementById('file-input');
const uploadBtn = document.getElementById('upload-btn');
const quickUploadBtn = document.getElementById('quick-upload');
const searchInput = document.getElementById('search-input');
const sortSelect = document.getElementById('sort-select');
const currentViewTitle = document.getElementById('current-view-title');
const contextMenu = document.getElementById('context-menu');
const breadcrumbsContainer = document.getElementById('breadcrumbs');
const newFolderBtn = document.getElementById('new-folder-btn');
const quickNewFolderBtn = document.getElementById('quick-new-folder');
const uploadPanel = document.getElementById('upload-panel');
const uploadList = document.getElementById('upload-list');
const uploadPanelClose = document.getElementById('upload-panel-close');
const filesCard = document.querySelector('.files-card');
const filterTabs = document.getElementById('filter-tabs');
const exportBtn = document.getElementById('export-data-btn');
const deleteAccountBtn = document.getElementById('delete-account-btn');
const viewToggleBtn = document.getElementById('view-toggle-btn');
const viewIconGrid = document.getElementById('view-icon-grid');
const viewIconTable = document.getElementById('view-icon-table');
const tableViewContainer = document.getElementById('table-view-container');
const gridViewContainer = document.getElementById('grid-view-container');
const smartFilters = document.getElementById('smart-filters');
const filterType = document.getElementById('filter-type');
const filterSize = document.getElementById('filter-size');
const offlineIndicator = document.getElementById('offline-indicator');

const previewModal = document.getElementById('preview-modal');
const previewTitle = document.getElementById('preview-title');
const previewBody = document.getElementById('preview-body');
const previewClose = document.getElementById('preview-close');

const versionsModal = document.getElementById('versions-modal');
const versionsTitle = document.getElementById('versions-title');
const versionsBody = document.getElementById('versions-body');
const versionsClose = document.getElementById('versions-close');

const selectAllCheckbox = document.getElementById('select-all-checkbox');
const bulkActionsBar = document.getElementById('bulk-actions-bar');
const selectedCountEl = document.getElementById('selected-count');

let currentView = 'all';
let currentSort = 'date-desc';
let currentFilter = 'all';
let currentFolderId = null;
let folderPathCache = [];
let currentUserId = null;
let favoritesCache = [];
let currentViewMode = 'table';

let allFilesCache = [];
let allFoldersCache = [];
let allUserFilesCache = [];
let sharedFilesCache = [];
let sharedByMeCache = [];
let selectedFile = null;
let selectedFiles = new Map();

const escapeHtml = (value) => String(value)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

function getFileIcon(name) {
    const ext = name.split('.').pop().toLowerCase();
    let cls = 'document', svg = '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path><polyline points="14 2 14 8 20 8"></polyline><line x1="16" y1="13" x2="8" y2="13"></line><line x1="16" y1="17" x2="8" y2="17"></line><polyline points="10 9 9 9 8 9"></polyline>';
    if (['jpg', 'jpeg', 'png', 'gif', 'svg', 'webp'].includes(ext)) { cls = 'image'; svg = '<rect x="3" y="3" width="18" height="18" rx="2" ry="2"></rect><circle cx="8.5" cy="8.5" r="1.5"></circle><polyline points="21 15 16 10 5 21"></polyline>'; }
    else if (['mp4', 'mov', 'avi', 'mkv', 'webm'].includes(ext)) { cls = 'video'; svg = '<polygon points="23 7 16 12 23 17 23 7"></polygon><rect x="1" y="5" width="15" height="14" rx="2" ry="2"></rect>'; }
    else if (['zip', 'rar', '7z', 'tar', 'gz'].includes(ext)) { cls = 'archive'; svg = '<path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"></path><polyline points="3.27 6.96 12 12.01 20.73 6.96"></polyline><line x1="12" y1="22.08" x2="12" y2="12"></line>'; }
    return `<svg class="file-icon ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${svg}</svg>`;
}

async function api(path, body) {
    const { data: { session } } = await db.auth.getSession();
    const headers = { 'Content-Type': 'application/json' };
    if (session) headers.Authorization = `Bearer ${session.access_token}`;
    const res = await fetch(path, { method: 'POST', headers, body: JSON.stringify(body) });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json.error || `Request failed (${res.status})`);
    return json;
}

async function logAudit(action, target) {
    if (!currentUserId) return;
    await db.from('audit_log').insert({ user_id: currentUserId, action, target });
}

function saveBlob(blob, fileName) {
    const objectUrl = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = objectUrl; a.download = fileName;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
}

async function generateThumbnail(file) {
    if (!file.type.startsWith('image/')) return null;
    return new Promise((resolve) => {
        const img = new Image();
        img.onload = () => {
            const canvas = document.createElement('canvas');
            const size = 150;
            canvas.width = size; canvas.height = size;
            const ctx = canvas.getContext('2d');
            const scale = Math.min(size / img.width, size / img.height);
            const x = (size - img.width * scale) / 2;
            const y = (size - img.height * scale) / 2;
            ctx.drawImage(img, x, y, img.width * scale, img.height * scale);
            resolve(canvas.toDataURL('image/jpeg', 0.7));
        };
        img.onerror = () => resolve(null);
        img.src = URL.createObjectURL(file);
    });
}

/* ---------- IndexedDB Offline Queue ---------- */
const DB_NAME = '47cloud_offline_db';
const STORE_NAME = 'uploads';
let dbInstance = null;

function openDB() {
    return new Promise((resolve, reject) => {
        if (dbInstance) return resolve(dbInstance);
        const request = indexedDB.open(DB_NAME, 1);
        request.onupgradeneeded = (e) => {
            const db = e.target.result;
            if (!db.objectStoreNames.contains(STORE_NAME)) db.createObjectStore(STORE_NAME, { keyPath: 'id', autoIncrement: true });
        };
        request.onsuccess = (e) => { dbInstance = e.target.result; resolve(dbInstance); };
        request.onerror = (e) => reject(e.target.error);
    });
}

async function queueUpload(file, userId, folderId) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        const store = tx.objectStore(STORE_NAME);
        const req = store.add({ file, userId, folderId, timestamp: Date.now() });
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
    });
}

async function getQueuedUploads() {
    const db = await openDB();
    return new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const store = tx.objectStore(STORE_NAME);
        const req = store.getAll();
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
    });
}

async function clearQueuedUpload(id) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        const store = tx.objectStore(STORE_NAME);
        const req = store.delete(id);
        req.onsuccess = () => resolve();
        req.onerror = () => reject(req.error);
    });
}

async function processQueue() {
    if (navigator.onLine) {
        offlineIndicator.classList.add('hidden');
        const queue = await getQueuedUploads();
        if (queue.length > 0) {
            notifications.showLoading(`PROCESSING ${queue.length} OFFLINE UPLOADS...`);
            for (const item of queue) {
                try {
                    await uploadFiles([item.file], item.userId, item.folderId, true);
                    await clearQueuedUpload(item.id);
                } catch (err) { console.error('Queue item failed:', err); }
            }
            notifications.hideLoading();
            loadDirectory();
        }
    } else {
        offlineIndicator.classList.remove('hidden');
    }
}

window.addEventListener('online', processQueue);
window.addEventListener('offline', () => offlineIndicator.classList.remove('hidden'));

const favKey = () => `47cloud_favorites_${currentUserId}`;
const loadFavorites = () => { try { favoritesCache = JSON.parse(localStorage.getItem(favKey()) || '[]'); } catch { favoritesCache = []; } };
const saveFavorites = () => localStorage.setItem(favKey(), JSON.stringify(favoritesCache));
function toggleFavorite(name) {
    if (favoritesCache.includes(name)) favoritesCache = favoritesCache.filter(f => f !== name);
    else favoritesCache.push(name);
    saveFavorites();
    renderFilteredFiles();
}

/* ---------- Upload Queue ---------- */
function showUploadPanel() { if (uploadPanel) uploadPanel.classList.remove('hidden'); }
function hideUploadPanel() { if (uploadPanel) uploadPanel.classList.add('hidden'); if (uploadList) uploadList.innerHTML = ''; }
function createUploadRow(name) {
    const row = document.createElement('div');
    row.className = 'upload-row';
    row.innerHTML = `<div class="upload-row-top"><span class="upload-name"></span><span class="upload-pct">0%</span></div><div class="upload-bar"><div class="upload-fill"></div></div>`;
    row.querySelector('.upload-name').textContent = name;
    uploadList.appendChild(row);
    return row;
}
function setProgress(row, pct) { row.querySelector('.upload-fill').style.width = `${pct}%`; row.querySelector('.upload-pct').textContent = `${Math.round(pct)}%`; }
function markRow(row, ok, label) { row.classList.add(ok ? 'done' : 'failed'); row.querySelector('.upload-pct').textContent = label; }
function putWithProgress(url, file, onProgress) {
    return new Promise((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open('PUT', url);
        if (file.type) xhr.setRequestHeader('Content-Type', file.type);
        xhr.upload.onprogress = (e) => { if (e.lengthComputable) onProgress((e.loaded / e.total) * 100); };
        xhr.onload = () => (xhr.status >= 200 && xhr.status < 300) ? resolve() : reject(new Error(`R2 ${xhr.status}`));
        xhr.onerror = () => reject(new Error('Network error'));
        xhr.send(file);
    });
}
async function uploadFiles(fileListObj, forceUserId = null, forceFolderId = null, isQueue = false) {
    const files = Array.from(fileListObj || []);
    if (!files.length) return;
    showUploadPanel();
    const { data: { user } } = await db.auth.getUser();
    const userId = forceUserId || user.id;
    const folderId = forceFolderId !== undefined ? forceFolderId : currentFolderId;
    
    if (!navigator.onLine && !isQueue) {
        for (const file of files) await queueUpload(file, userId, folderId);
        notifications.add('OFFLINE. UPLOADS QUEUED.', 'info');
        processQueue();
        return;
    }

    let used = allUserFilesCache.reduce((s, f) => s + (f.size || 0), 0);
    let succeeded = 0;
    for (const file of files) {
        if (file.size > MAX_BYTES) { notifications.add(`${file.name} IS LARGER THAN 5 GB.`, 'error'); continue; }
        if (used + file.size > QUOTA_BYTES) { notifications.add(`${file.name} EXCEEDS YOUR 1 GB QUOTA.`, 'error'); continue; }
        const row = createUploadRow(file.name);
        try {
            const { url } = await api('/.netlify/functions/r2-presign', { action: 'upload', fileName: file.name, userId: userId, folderId: folderId, fileSize: file.size });
            await putWithProgress(url, file, (p) => setProgress(row, p));
            
            const thumbData = await generateThumbnail(file);
            if (thumbData) {
                const thumbBlob = await (await fetch(thumbData)).blob();
                await fetch(url.replace(file.name, `${THUMB_PREFIX}/${file.name}.jpg`), { method: 'PUT', body: thumbBlob, headers: { 'Content-Type': 'image/jpeg' } }).catch(() => null);
            }

            markRow(row, true, '100%'); used += file.size; succeeded++;
        } catch (err) { markRow(row, false, 'FAILED'); notifications.add(`FAILED: ${file.name} - ${err.message}`, 'error'); }
    }
    if (succeeded > 0 && !isQueue) { notifications.add(`${succeeded} FILE(S) UPLOADED.`, 'success'); loadDirectory(); }
}

/* ---------- Preview Modal ---------- */
async function openPreview(fileName) {
    previewTitle.textContent = fileName;
    previewBody.innerHTML = '<div class="loading-text">LOADING PREVIEW...</div>';
    previewModal.classList.remove('hidden');
    try {
        const { data: { user } } = await db.auth.getUser();
        const { url } = await api('/.netlify/functions/r2-presign', { action: 'preview', fileName, userId: user.id, folderId: currentFolderId });
        const res = await fetch(url);
        if (!res.ok) throw new Error('FAILED TO FETCH');
        const blob = await res.blob();
        const blobUrl = URL.createObjectURL(blob);
        const ext = fileName.split('.').pop().toLowerCase();
        previewBody.innerHTML = '';
        if (['jpg', 'jpeg', 'png', 'gif', 'webp', 'svg'].includes(ext)) previewBody.innerHTML = `<img src="${blobUrl}">`;
        else if (['mp4', 'webm', 'mov'].includes(ext)) previewBody.innerHTML = `<video controls src="${blobUrl}"></video>`;
        else if (ext === 'pdf') previewBody.innerHTML = `<iframe src="${blobUrl}"></iframe>`;
        else if (['txt', 'md', 'json', 'js', 'html', 'css', 'csv', 'log'].includes(ext)) {
            const pre = document.createElement('pre'); pre.textContent = await blob.text(); previewBody.appendChild(pre);
        } else {
            previewBody.innerHTML = `<p>PREVIEW NOT AVAILABLE. <a href="${blobUrl}" download="${escapeHtml(fileName)}">DOWNLOAD INSTEAD</a>.</p>`;
        }
    } catch (err) { previewBody.innerHTML = `<p>FAILED TO LOAD PREVIEW: ${err.message}</p>`; }
}
if (previewClose) previewClose.addEventListener('click', () => { previewModal.classList.add('hidden'); previewBody.innerHTML = ''; });
document.querySelector('.preview-backdrop')?.addEventListener('click', () => { previewModal.classList.add('hidden'); previewBody.innerHTML = ''; });

/* ---------- Versions Modal ---------- */
async function openVersionsModal(fileName) {
    versionsTitle.textContent = `VERSIONS: ${fileName}`;
    versionsBody.innerHTML = '<div class="loading-text">LOADING VERSIONS...</div>';
    versionsModal.classList.remove('hidden');
    try {
        const { data: { user } } = await db.auth.getUser();
        const { versions } = await api('/.netlify/functions/r2-presign', { action: 'get-versions', fileName, userId: user.id });
        if (!versions.length) { versionsBody.innerHTML = '<p class="message">NO PREVIOUS VERSIONS FOUND.</p>'; return; }
        versionsBody.innerHTML = versions.map(v => `
            <div class="version-item">
                <div class="version-info">
                    <div>${new Date(v.created_at).toLocaleString()}</div>
                    <div class="version-size">${(v.size / 1024).toFixed(1)} KB</div>
                </div>
                <button class="secondary-btn small-btn" data-action="restore-version" data-id="${v.id}" data-name="${escapeHtml(v.file_name)}">RESTORE</button>
            </div>
        `).join('');
    } catch (err) { versionsBody.innerHTML = `<p>FAILED: ${err.message}</p>`; }
}
if (versionsClose) versionsClose.addEventListener('click', () => { versionsModal.classList.add('hidden'); versionsBody.innerHTML = ''; });
versionsBody.addEventListener('click', async (e) => {
    const btn = e.target.closest('button');
    if (!btn || btn.dataset.action !== 'restore-version') return;
    if (!confirm('RESTORE THIS VERSION? THE CURRENT FILE WILL BE ARCHIVED.')) return;
    try {
        const { data: { user } } = await db.auth.getUser();
        await api('/.netlify/functions/r2-presign', { action: 'restore-version', fileName: btn.dataset.name, versionId: btn.dataset.id, userId: user.id });
        await logAudit('restore_version', btn.dataset.name);
        versionsModal.classList.add('hidden');
        notifications.add('VERSION RESTORED.', 'success');
        loadDirectory();
    } catch (err) { notifications.add(`FAILED: ${err.message}`, 'error'); }
});

/* ---------- Multi-Select ---------- */
function updateBulkBar() {
    if (selectedFiles.size > 0) { bulkActionsBar.classList.remove('hidden'); selectedCountEl.textContent = `${selectedFiles.size} SELECTED`; }
    else bulkActionsBar.classList.add('hidden');
    const rows = currentViewMode === 'table' ? ui.fileList.querySelectorAll('tr[data-type]') : gridViewContainer.querySelectorAll('.grid-item[data-type]');
    selectAllCheckbox.checked = rows.length > 0 && selectedFiles.size === rows.length;
    selectAllCheckbox.indeterminate = selectedFiles.size > 0 && selectedFiles.size < rows.length;
}
function toggleSelection(type, id, name, checkbox) {
    const key = `${type}-${id || name}`;
    if (selectedFiles.has(key)) selectedFiles.delete(key);
    else selectedFiles.add(key, { type, id, name });
    if (checkbox) checkbox.checked = selectedFiles.has(key);
    updateBulkBar();
}
function clearSelection() { selectedFiles.clear(); updateBulkBar(); ui.fileList.querySelectorAll('.row-checkbox').forEach(cb => cb.checked = false); gridViewContainer.querySelectorAll('.grid-checkbox').forEach(cb => cb.checked = false); }
document.getElementById('bulk-clear-btn')?.addEventListener('click', clearSelection);
document.getElementById('bulk-delete-btn')?.addEventListener('click', async () => {
    if (!confirm(`MOVE ${selectedFiles.size} ITEMS TO TRASH?`)) return;
    notifications.showLoading('MOVING TO TRASH...');
    for (const item of selectedFiles.values()) {
        if (item.type === 'folder') await trashFolder(item.id, item.name);
        else await trashFile(item.name);
    }
    notifications.hideLoading(); clearSelection(); loadDirectory();
});
document.getElementById('bulk-move-btn')?.addEventListener('click', async () => {
    const destName = prompt("MOVE TO WHICH FOLDER? ENTER EXACT FOLDER NAME (LEAVE EMPTY FOR ROOT):");
    let destId = "root";
    if (destName && destName.trim()) {
        const { data } = await db.from('folders').select('id').eq('user_id', currentUserId).eq('name', destName.trim()).is('deleted_at', null).single();
        if (!data) { notifications.add('FOLDER NOT FOUND.', 'error'); return; }
        destId = data.id;
    }
    notifications.showLoading('MOVING ITEMS...');
    const { data: { user } } = await db.auth.getUser();
    for (const item of selectedFiles.values()) {
        if (item.type === 'file') {
            await api('/.netlify/functions/r2-presign', { action: 'move', fileName: item.name, userId: user.id, folderId: currentFolderId, newFolderId: destId });
            await logAudit('move', item.name);
        } else {
            await db.from('folders').update({ parent_id: destId === "root" ? null : destId }).eq('id', item.id);
        }
    }
    notifications.hideLoading(); clearSelection(); loadDirectory();
});
document.getElementById('bulk-zip-btn')?.addEventListener('click', async () => {
    if (selectedFiles.size === 0) return;
    notifications.showLoading('PREPARING ZIP...');
    const zip = new JSZip();
    const { data: { user } } = await db.auth.getUser();
    let count = 0;
    for (const item of selectedFiles.values()) {
        if (item.type !== 'file') continue;
        try {
            const { url } = await api('/.netlify/functions/r2-presign', { action: 'download', fileName: item.name, userId: user.id, folderId: currentFolderId });
            const res = await fetch(url);
            if (!res.ok) continue;
            zip.file(item.name, await res.blob());
            count++;
        } catch (err) { console.error(err); }
    }
    if (count === 0) { notifications.hideLoading(); notifications.add('NO FILES ADDED TO ZIP.', 'error'); return; }
    const content = await zip.generateAsync({ type: 'blob' });
    saveBlob(content, '47cloud-export.zip');
    notifications.hideLoading();
    notifications.add(`ZIP DOWNLOADED (${count} FILES).`, 'success');
});
selectAllCheckbox?.addEventListener('change', (e) => {
    const rows = currentViewMode === 'table' ? ui.fileList.querySelectorAll('tr[data-type]') : gridViewContainer.querySelectorAll('.grid-item[data-type]');
    rows.forEach(row => {
        const cb = row.querySelector('.row-checkbox') || row.querySelector('.grid-checkbox');
        toggleSelection(row.dataset.type, row.dataset.id, row.dataset.name, cb);
        cb.checked = e.target.checked;
    });
    updateBulkBar();
});

/* ---------- Export & Account Deletion ---------- */
async function exportAllData() {
    notifications.showLoading('PREPARING EXPORT LIST...');
    try {
        const { data: { user } } = await db.auth.getUser();
        const { data: folders } = await db.from('folders').select('id').eq('user_id', user.id).is('deleted_at', null);
        const targets = [{ folderId: null }, ...(folders || []).map(f => ({ folderId: f.id }))];
        const files = [];
        for (const t of targets) {
            const prefix = t.folderId ? `${user.id}/${t.folderId}/` : `${user.id}/`;
            const { contents } = await api('/.netlify/functions/r2-list', { prefix });
            (contents || []).forEach(c => files.push({ name: c.name, folderId: t.folderId }));
        }
        notifications.hideLoading();
        if (!files.length) { notifications.add('NOTHING TO EXPORT.', 'info'); return; }
        if (files.length > 25 && !confirm(`EXPORT ${files.length} FILES ONE BY ONE?`)) return;
        notifications.showLoading(`EXPORTING ${files.length} FILES...`);
        for (const f of files) {
            const { url } = await api('/.netlify/functions/r2-presign', { action: 'download', fileName: f.name, userId: user.id, folderId: f.folderId });
            const res = await fetch(url);
            if (!res.ok) continue;
            saveBlob(await res.blob(), f.name);
            await new Promise(r => setTimeout(r, 400));
        }
        notifications.hideLoading(); notifications.add('EXPORT COMPLETE.', 'success');
    } catch (err) { notifications.hideLoading(); notifications.add(`EXPORT FAILED: ${err.message}`, 'error'); }
}

async function deleteAccount() {
    if (!confirm('PERMANENTLY DELETE YOUR ACCOUNT AND ALL DATA?')) return;
    const typed = prompt('TYPE DELETE TO CONFIRM:');
    if (typed !== 'DELETE') { notifications.add('ACCOUNT DELETION CANCELLED.', 'info'); return; }
    notifications.showLoading('DELETING ACCOUNT...');
    try {
        const { data: { user } } = await db.auth.getUser();
        await api('/.netlify/functions/r2-presign', { action: 'delete-account', userId: user.id });
        await db.auth.signOut();
        window.location.reload();
    } catch (err) { notifications.hideLoading(); notifications.add(`DELETION FAILED: ${err.message}`, 'error'); }
}

/* ---------- View Toggle & Smart Filters ---------- */
if (viewToggleBtn) {
    viewToggleBtn.addEventListener('click', () => {
        currentViewMode = currentViewMode === 'table' ? 'grid' : 'table';
        if (currentViewMode === 'grid') {
            tableViewContainer.classList.add('hidden');
            gridViewContainer.classList.remove('hidden');
            viewIconGrid.classList.add('hidden');
            viewIconTable.classList.remove('hidden');
        } else {
            tableViewContainer.classList.remove('hidden');
            gridViewContainer.classList.add('hidden');
            viewIconGrid.classList.remove('hidden');
            viewIconTable.classList.add('hidden');
        }
        renderFilteredFiles();
    });
}

if (filterType) filterType.addEventListener('change', () => renderFilteredFiles());
if (filterSize) filterSize.addEventListener('change', () => renderFilteredFiles());

/* ---------- Events ---------- */
export function initStorageEvents() {
    notifications.init();
    processQueue(); // Check for offline uploads on load
    uploadBtn.addEventListener('click', () => fileInput.click());
    if (quickUploadBtn) quickUploadBtn.addEventListener('click', () => fileInput.click());
    if (newFolderBtn) newFolderBtn.addEventListener('click', () => createFolder());
    if (quickNewFolderBtn) quickNewFolderBtn.addEventListener('click', () => createFolder());
    if (uploadPanelClose) uploadPanelClose.addEventListener('click', hideUploadPanel);
    if (exportBtn) exportBtn.addEventListener('click', exportAllData);
    if (deleteAccountBtn) deleteAccountBtn.addEventListener('click', deleteAccount);

    fileInput.addEventListener('change', async () => { await uploadFiles(fileInput.files); fileInput.value = ''; });
    if (filesCard) {
        filesCard.addEventListener('dragover', (e) => { e.preventDefault(); filesCard.classList.add('dragover'); });
        filesCard.addEventListener('dragleave', () => filesCard.classList.remove('dragover'));
        filesCard.addEventListener('drop', async (e) => { e.preventDefault(); filesCard.classList.remove('dragover'); await uploadFiles(e.dataTransfer.files); });
    }

    if (searchInput) searchInput.addEventListener('input', () => {
        if (searchInput.value.trim()) smartFilters.classList.remove('hidden');
        else smartFilters.classList.add('hidden');
        renderFilteredFiles();
    });
    if (sortSelect) sortSelect.addEventListener('change', (e) => { currentSort = e.target.value; renderFilteredFiles(); });
    document.querySelectorAll('.filter-btn').forEach(btn => btn.addEventListener('click', () => {
        document.querySelectorAll('.filter-btn').forEach(b => b.classList.remove('active'));
        btn.classList.add('active'); currentFilter = btn.dataset.filter; renderFilteredFiles();
    }));

    document.querySelectorAll('.nav-item').forEach(item => item.addEventListener('click', async (e) => {
        e.preventDefault();
        const view = item.dataset.view;
        if (!view) return;
        document.querySelectorAll('.nav-item').forEach(nav => nav.classList.remove('active'));
        item.classList.add('active');
        currentView = view; currentFolderId = null; folderPathCache = []; clearSelection();
        renderBreadcrumbs();
        filterTabs.classList.toggle('hidden', view === 'trash' || view === 'shared' || view === 'shared-out' || view === 'recent' || view === 'activity');
        if (view === 'shared') { currentViewTitle.textContent = 'SHARED WITH ME'; await loadSharedFiles(); }
        else if (view === 'shared-out') { currentViewTitle.textContent = 'SHARED BY ME'; await loadSharedByMe(); }
        else if (view === 'trash') { currentViewTitle.textContent = 'TRASH'; await loadTrash(); }
        else if (view === 'recent') { currentViewTitle.textContent = 'RECENT FILES'; await loadRecentFiles(); }
        else if (view === 'activity') { currentViewTitle.textContent = 'ACTIVITY LOG'; await loadActivity(); }
        else { currentViewTitle.textContent = view === 'favorites' ? 'FAVORITES' : 'ALL FILES'; await loadDirectory(); }
    }));

    ui.fileList.addEventListener('contextmenu', (e) => {
        if (['shared', 'shared-out', 'trash', 'recent', 'activity'].includes(currentView)) return;
        const row = e.target.closest('tr');
        if (!row || !row.dataset.type) return;
        e.preventDefault();
        selectedFile = { name: row.dataset.name, type: row.dataset.type, id: row.dataset.id };
        window.setLastSelectedFile(selectedFile);
        const isFolder = selectedFile.type === 'folder';
        contextMenu.querySelector('[data-action="open"]').style.display = isFolder ? 'block' : 'none';
        contextMenu.querySelector('[data-action="preview"]').style.display = isFolder ? 'none' : 'block';
        contextMenu.querySelector('[data-action="download"]').style.display = isFolder ? 'none' : 'block';
        contextMenu.querySelector('[data-action="share"]').style.display = isFolder ? 'none' : 'block';
        contextMenu.querySelector('[data-action="public-share"]').style.display = isFolder ? 'none' : 'block';
        contextMenu.querySelector('[data-action="favorite"]').style.display = isFolder ? 'none' : 'block';
        contextMenu.querySelector('[data-action="versions"]').style.display = isFolder ? 'none' : 'block';
        contextMenu.querySelector('[data-action="favorite"]').textContent = favoritesCache.includes(selectedFile.name) ? 'REMOVE FROM FAVORITES' : 'ADD TO FAVORITES';
        contextMenu.classList.remove('hidden');
        const rect = contextMenu.getBoundingClientRect();
        contextMenu.style.left = `${Math.max(8, Math.min(e.clientX, window.innerWidth - rect.width - 8))}px`;
        contextMenu.style.top = `${Math.max(8, Math.min(e.clientY, window.innerHeight - rect.height - 8))}px`;
    });
    document.addEventListener('click', (e) => { if (!contextMenu.contains(e.target)) contextMenu.classList.add('hidden'); });

    contextMenu.addEventListener('click', async (e) => {
        const btn = e.target.closest('button');
        if (!btn || !selectedFile) return;
        const action = btn.dataset.action;
        contextMenu.classList.add('hidden');
        if (action === 'open') navigateToFolder(selectedFile.id, selectedFile.name);
        else if (action === 'preview') openPreview(selectedFile.name);
        else if (action === 'download') await downloadFile(selectedFile.name);
        else if (action === 'favorite') toggleFavorite(selectedFile.name);
        else if (action === 'share') await shareFile(selectedFile.name);
        else if (action === 'public-share') await getPublicLink(selectedFile.name);
        else if (action === 'versions') openVersionsModal(selectedFile.name);
        else if (action === 'rename') selectedFile.type === 'folder' ? await renameFolder(selectedFile.id, selectedFile.name) : await renameFile(selectedFile.name);
        else if (action === 'delete') selectedFile.type === 'folder' ? await trashFolder(selectedFile.id, selectedFile.name) : await trashFile(selectedFile.name);
    });

    ui.fileList.addEventListener('dblclick', (e) => {
        const row = e.target.closest('tr');
        if (!row) return;
        if (row.dataset.type === 'folder') navigateToFolder(row.dataset.id, row.dataset.name);
        else if (row.dataset.type === 'file' && currentView !== 'trash') openPreview(row.dataset.name);
    });

    ui.fileList.addEventListener('click', async (e) => {
        const btn = e.target.closest('button');
        const checkbox = e.target.closest('.row-checkbox');
        const row = e.target.closest('tr');
        if (checkbox && row) { toggleSelection(row.dataset.type, row.dataset.id, row.dataset.name, checkbox); return; }
        if (!btn) return;
        const action = btn.dataset.action;
        if (action === 'download-shared') await downloadShared(btn.dataset.name, btn.dataset.owner, btn.dataset.folder || null);
        else if (action === 'revoke-share') await revokeShare(btn.dataset.id, btn.dataset.name, btn.dataset.email);
        else if (action === 'restore') await restoreFile(btn.dataset.name);
        else if (action === 'delete-forever') await deleteForever(btn.dataset.name);
        else if (action === 'restore-folder') await restoreFolder(btn.dataset.id);
        else if (action === 'delete-folder-forever') await deleteFolderForever(btn.dataset.id);
        else if (action === 'favorite') toggleFavorite(btn.dataset.name);
        else if (action === 'download') await downloadFile(btn.dataset.name);
        else if (action === 'delete') row.dataset.type === 'folder' ? await trashFolder(row.dataset.id, btn.dataset.name) : await trashFile(btn.dataset.name);
    });

    gridViewContainer.addEventListener('click', async (e) => {
        const checkbox = e.target.closest('.grid-checkbox');
        const item = e.target.closest('.grid-item');
        if (checkbox && item) { toggleSelection(item.dataset.type, item.dataset.id, item.dataset.name, checkbox); return; }
        const btn = e.target.closest('button');
        if (!btn) return;
        const action = btn.dataset.action;
        const name = btn.dataset.name;
        if (action === 'download') await downloadFile(name);
        else if (action === 'delete') await trashFile(name);
    });

    gridViewContainer.addEventListener('dblclick', (e) => {
        const item = e.target.closest('.grid-item');
        if (!item) return;
        if (item.dataset.type === 'folder') navigateToFolder(item.dataset.id, item.dataset.name);
        else if (item.dataset.type === 'file' && currentView !== 'trash') openPreview(item.dataset.name);
    });

    window.addEventListener('47cloud-rename', (e) => { if (e.detail) renameFile(e.detail); });
    window.addEventListener('47cloud-delete', (e) => {
        const item = e.detail;
        if (item) {
            if (item.type === 'folder') trashFolder(item.id, item.name);
            else trashFile(item.name);
        }
    });
}

/* ---------- Data Loading ---------- */
export async function loadDirectory() {
    const { data: { user } } = await db.auth.getUser();
    if (!user) return;
    currentUserId = user.id;
    notifications.bindUser(user.id);
    loadFavorites();
    notifications.showLoading('LOADING FILES...');
    try {
        let folderQuery = db.from('folders').select('*').eq('user_id', user.id).is('deleted_at', null);
        folderQuery = currentFolderId === null ? folderQuery.is('parent_id', null) : folderQuery.eq('parent_id', currentFolderId);
        const { data: folders } = await folderQuery;
        allFoldersCache = folders || [];
        const prefix = currentFolderId ? `${user.id}/${currentFolderId}/` : `${user.id}/`;
        const { contents } = await api('/.netlify/functions/r2-list', { prefix });
        allFilesCache = contents || [];
        notifications.hideLoading();
        renderFilteredFiles();
        await refreshUsage();
    } catch (error) { notifications.hideLoading(); notifications.add(`FAILED TO LOAD: ${error.message}`, 'error'); }
}

async function loadRecentFiles() {
    const { data: { user } } = await db.auth.getUser();
    if (!user) return;
    currentUserId = user.id;
    notifications.showLoading('LOADING RECENT...');
    try {
        const prefix = `${user.id}/`;
        const { contents } = await api('/.netlify/functions/r2-list', { prefix });
        allUserFilesCache = (contents || []).filter(c => !c.name.startsWith(THUMB_PREFIX));
        allFilesCache = [...allUserFilesCache].sort((a, b) => new Date(b.lastModified) - new Date(a.lastModified)).slice(0, 20);
        allFoldersCache = [];
        notifications.hideLoading();
        renderFilteredFiles();
    } catch (error) { notifications.hideLoading(); notifications.add(`FAILED TO LOAD: ${error.message}`, 'error'); }
}

async function loadActivity() {
    const { data: { user } } = await db.auth.getUser();
    if (!user) return;
    currentUserId = user.id;
    notifications.showLoading('LOADING ACTIVITY...');
    try {
        const { data, error } = await db.from('audit_log').select('*').eq('user_id', user.id).order('created_at', { ascending: false }).limit(50);
        notifications.hideLoading();
        if (error) throw error;
        renderActivity(data || []);
    } catch (err) { notifications.hideLoading(); notifications.add(`FAILED TO LOAD: ${err.message}`, 'error'); }
}

function renderActivity(items) {
    if (!ui.fileList) return;
    ui.fileList.innerHTML = '';
    if (!items.length) {
        ui.fileList.innerHTML = `<tr><td colspan="5"><div class="empty-state">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><polyline points="22 12 18 12 15 21 9 3 6 12 2 12"></polyline></svg>
            <h3>NO ACTIVITY YET</h3><p>YOUR ACTIONS WILL APPEAR HERE.</p>
        </div></td></tr>`;
        document.getElementById('file-count').textContent = '0 ITEMS'; return;
    }
    items.forEach(item => {
        const row = document.createElement('tr');
        row.innerHTML = `
            <td></td>
            <td class="name-cell"><strong>${item.action.replace('_', ' ').toUpperCase()}</strong></td>
            <td colspan="2" class="muted-cell">${escapeHtml(item.target || '')}</td>
            <td class="muted-cell relative-time" title="${new Date(item.created_at).toLocaleString()}">${window.relativeTime(item.created_at)}</td>`;
        ui.fileList.appendChild(row);
    });
    document.getElementById('file-count').textContent = `${items.length} ITEMS`;
}

async function refreshUsage() {
    try {
        const { objects, quota } = await api('/.netlify/functions/r2-presign', { action: 'usage', userId: currentUserId });
        allUserFilesCache = objects || [];
        updateStorageOverview(allUserFilesCache, quota || QUOTA_BYTES);
    } catch { updateStorageOverview(allFilesCache, QUOTA_BYTES); }
}

async function loadTrash() {
    const { data: { user } } = await db.auth.getUser();
    currentUserId = user.id;
    notifications.showLoading('LOADING TRASH...');
    try {
        const { contents } = await api('/.netlify/functions/r2-list', { prefix: `${user.id}/${TRASH_PREFIX}/` });
        allFilesCache = contents || [];
        const { data: folders } = await db.from('folders').select('*').eq('user_id', user.id).not('deleted_at', 'is', null);
        allFoldersCache = folders || [];
        notifications.hideLoading();
        renderTrash();
    } catch (err) { notifications.hideLoading(); notifications.add(`FAILED TO LOAD TRASH: ${err.message}`, 'error'); }
}

/* ---------- Rendering ---------- */
function renderFilteredFiles() {
    let filesToShow = [...allFilesCache];
    let foldersToShow = [...allFoldersCache];
    const searchTerm = searchInput ? searchInput.value.toLowerCase() : '';
    const typeFilter = filterType ? filterType.value : 'all';
    const sizeFilter = filterSize ? filterSize.value : 'all';

    if (searchTerm) { filesToShow = allUserFilesCache.filter(f => f.name.toLowerCase().includes(searchTerm)); foldersToShow = []; }
    if (currentView === 'favorites') { filesToShow = filesToShow.filter(file => favoritesCache.includes(file.name)); foldersToShow = []; }
    
    if (currentFilter !== 'all' && !searchTerm) {
        filesToShow = filesToShow.filter(file => {
            const ext = file.name.split('.').pop().toLowerCase();
            if (currentFilter === 'documents') return ['pdf', 'doc', 'docx', 'txt', 'xls', 'xlsx', 'zip', 'ppt', 'pptx'].includes(ext);
            if (currentFilter === 'images') return ['jpg', 'jpeg', 'png', 'gif', 'svg', 'webp'].includes(ext);
            if (currentFilter === 'videos') return ['mp4', 'mov', 'avi', 'mkv', 'webm'].includes(ext);
            return !['pdf', 'doc', 'docx', 'txt', 'xls', 'xlsx', 'zip', 'ppt', 'pptx', 'jpg', 'jpeg', 'png', 'gif', 'svg', 'webp', 'mp4', 'mov', 'avi', 'mkv', 'webm'].includes(ext);
        });
    }

    if (typeFilter !== 'all') {
        filesToShow = filesToShow.filter(file => {
            const ext = file.name.split('.').pop().toLowerCase();
            if (typeFilter === 'images') return ['jpg', 'jpeg', 'png', 'gif', 'svg', 'webp'].includes(ext);
            if (typeFilter === 'documents') return ['pdf', 'doc', 'docx', 'txt', 'xls', 'xlsx', 'zip', 'ppt', 'pptx'].includes(ext);
            if (typeFilter === 'videos') return ['mp4', 'mov', 'avi', 'mkv', 'webm'].includes(ext);
            return false;
        });
    }

    if (sizeFilter !== 'all') {
        filesToShow = filesToShow.filter(file => {
            const sizeMB = (file.size || 0) / (1024 * 1024);
            if (sizeFilter === 'small') return sizeMB < 1;
            if (sizeFilter === 'medium') return sizeMB >= 1 && sizeMB <= 10;
            if (sizeFilter === 'large') return sizeMB > 10;
            return true;
        });
    }

    filesToShow = sortFiles(filesToShow);
    foldersToShow.sort((a, b) => a.name.localeCompare(b.name));

    if (currentViewMode === 'table') {
        tableViewContainer.classList.remove('hidden');
        gridViewContainer.classList.add('hidden');
        if (!ui.fileList) return;
        ui.fileList.innerHTML = '';
        if (!foldersToShow.length && !filesToShow.length) {
            ui.fileList.innerHTML = `<tr><td colspan="5"><div class="empty-state">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"></path></svg>
                <h3>NO FILES HERE</h3><p>UPLOAD A FILE OR CREATE A FOLDER TO GET STARTED.</p>
            </div></td></tr>`;
            document.getElementById('file-count').textContent = '0 ITEMS'; return;
        }
        foldersToShow.forEach(folder => {
            const row = document.createElement('tr');
            row.className = 'folder-row'; row.dataset.type = 'folder'; row.dataset.id = folder.id; row.dataset.name = folder.name;
            const isChecked = selectedFiles.has(`folder-${folder.id}`);
            row.innerHTML = `
                <td><input type="checkbox" class="row-checkbox" ${isChecked ? 'checked' : ''}></td>
                <td class="name-cell"><svg class="file-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"></path></svg><span>${escapeHtml(folder.name)}</span></td>
                <td class="muted-cell">-</td>
                <td class="muted-cell relative-time" title="${new Date(folder.created_at).toLocaleString()}">${window.relativeTime(folder.created_at)}</td>
                <td><button class="action-link danger" data-action="delete" data-name="${escapeHtml(folder.name)}">DELETE</button></td>`;
            ui.fileList.appendChild(row);
        });
        filesToShow.forEach(file => {
            const row = document.createElement('tr');
            row.dataset.type = 'file'; row.dataset.name = file.name;
            const isFav = favoritesCache.includes(file.name);
            const isChecked = selectedFiles.has(`file-${file.name}`);
            const sizeKB = file.size ? (file.size / 1024).toFixed(1) : '0.0';
            const absDate = file.lastModified ? new Date(file.lastModified).toLocaleString() : 'UNKNOWN';
            row.innerHTML = `
                <td><input type="checkbox" class="row-checkbox" ${isChecked ? 'checked' : ''}></td>
                <td class="name-cell">${getFileIcon(file.name)}<button class="fav-btn ${isFav ? 'active' : ''}" data-action="favorite" data-name="${escapeHtml(file.name)}">${isFav ? '★' : '☆'}</button><span>${escapeHtml(file.name)}</span></td>
                <td>${sizeKB} KB</td>
                <td class="muted-cell relative-time" title="${absDate}">${file.lastModified ? window.relativeTime(file.lastModified) : 'UNKNOWN'}</td>
                <td><button class="action-link" data-action="download" data-name="${escapeHtml(file.name)}">DOWNLOAD</button><button class="action-link danger" data-action="delete" data-name="${escapeHtml(file.name)}">DELETE</button></td>`;
            ui.fileList.appendChild(row);
        });
        document.getElementById('file-count').textContent = `${foldersToShow.length + filesToShow.length} ITEMS`;
    } else {
        tableViewContainer.classList.add('hidden');
        gridViewContainer.classList.remove('hidden');
        gridViewContainer.innerHTML = '';
        if (!foldersToShow.length && !filesToShow.length) {
            gridViewContainer.innerHTML = `<div class="empty-state" style="grid-column: 1/-1;">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"></path></svg>
                <h3>NO FILES HERE</h3><p>UPLOAD A FILE OR CREATE A FOLDER TO GET STARTED.</p>
            </div>`;
            document.getElementById('file-count').textContent = '0 ITEMS'; return;
        }
        foldersToShow.forEach(folder => {
            const isChecked = selectedFiles.has(`folder-${folder.id}`);
            const item = document.createElement('div');
            item.className = 'grid-item'; item.dataset.type = 'folder'; item.dataset.id = folder.id; item.dataset.name = folder.name;
            item.innerHTML = `<input type="checkbox" class="grid-checkbox" ${isChecked ? 'checked' : ''}>
                <div class="grid-icon"><svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"></path></svg></div>
                <div class="grid-name">${escapeHtml(folder.name)}</div>`;
            gridViewContainer.appendChild(item);
        });
        filesToShow.forEach(file => {
            const isChecked = selectedFiles.has(`file-${file.name}`);
            const item = document.createElement('div');
            item.className = 'grid-item'; item.dataset.type = 'file'; item.dataset.name = file.name;
            item.innerHTML = `<input type="checkbox" class="grid-checkbox" ${isChecked ? 'checked' : ''}>
                <div class="grid-icon">${getFileIcon(file.name)}</div>
                <div class="grid-name">${escapeHtml(file.name)}</div>`;
            gridViewContainer.appendChild(item);
        });
        document.getElementById('file-count').textContent = `${foldersToShow.length + filesToShow.length} ITEMS`;
    }
}

function renderTrash() {
    if (!ui.fileList) return;
    ui.fileList.innerHTML = '';
    if (!allFoldersCache.length && !allFilesCache.length) {
        ui.fileList.innerHTML = `<tr><td colspan="5"><div class="empty-state">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path></svg>
            <h3>TRASH IS EMPTY</h3><p>DELETED FILES WILL APPEAR HERE.</p>
        </div></td></tr>`;
        document.getElementById('file-count').textContent = '0 ITEMS'; return;
    }
    allFoldersCache.forEach(folder => {
        const row = document.createElement('tr'); row.dataset.type = 'folder'; row.dataset.id = folder.id; row.dataset.name = folder.name;
        row.innerHTML = `
            <td></td><td class="name-cell"><span>${escapeHtml(folder.name)}</span></td><td class="muted-cell">FOLDER</td>
            <td class="muted-cell relative-time" title="${new Date(folder.deleted_at).toLocaleString()}">${window.relativeTime(folder.deleted_at)}</td>
            <td><button class="action-link" data-action="restore-folder" data-id="${folder.id}">RESTORE</button><button class="action-link danger" data-action="delete-folder-forever" data-id="${folder.id}" data-name="${escapeHtml(folder.name)}">DELETE FOREVER</button></td>`;
        ui.fileList.appendChild(row);
    });
    allFilesCache.forEach(file => {
        const row = document.createElement('tr'); row.dataset.type = 'file'; row.dataset.name = file.name;
        const sizeKB = file.size ? (file.size / 1024).toFixed(1) : '0.0';
        const absDate = file.lastModified ? new Date(file.lastModified).toLocaleString() : 'UNKNOWN';
        row.innerHTML = `
            <td></td><td class="name-cell">${getFileIcon(file.name)}<span>${escapeHtml(file.name)}</span></td><td>${sizeKB} KB</td>
            <td class="muted-cell relative-time" title="${absDate}">${file.lastModified ? window.relativeTime(file.lastModified) : 'UNKNOWN'}</td>
            <td><button class="action-link" data-action="restore" data-name="${escapeHtml(file.name)}">RESTORE</button><button class="action-link danger" data-action="delete-forever" data-name="${escapeHtml(file.name)}">DELETE FOREVER</button></td>`;
        ui.fileList.appendChild(row);
    });
    document.getElementById('file-count').textContent = `${allFoldersCache.length + allFilesCache.length} ITEMS`;
}

function updateStorageOverview(files, quota = QUOTA_BYTES) {
    let totalBytes = 0;
    const types = { IMAGES: 0, DOCUMENTS: 0, VIDEOS: 0, OTHERS: 0 };
    files.forEach(file => {
        const size = file.size || 0; totalBytes += size;
        const ext = file.name.split('.').pop().toLowerCase();
        if (['jpg', 'jpeg', 'png', 'gif', 'svg', 'webp'].includes(ext)) types.IMAGES += size;
        else if (['pdf', 'doc', 'docx', 'txt', 'xls', 'xlsx', 'zip', 'ppt', 'pptx'].includes(ext)) types.DOCUMENTS += size;
        else if (['mp4', 'mov', 'avi', 'mkv', 'webm'].includes(ext)) types.VIDEOS += size;
        else types.OTHERS += size;
    });
    document.getElementById('storage-used').textContent = `${(totalBytes / (1024 * 1024)).toFixed(1)} MB`;
    const quotaEl = document.getElementById('storage-quota');
    if (quotaEl) quotaEl.textContent = `OF ${(quota / (1024 * 1024 * 1024)).toFixed(0)} GB`;
    document.getElementById('storage-fill').style.width = `${Math.min((totalBytes / quota) * 100, 100)}%`;
    const statsContainer = document.getElementById('overview-stats');
    if (statsContainer) {
        statsContainer.innerHTML = Object.entries(types).map(([label, bytes]) => `<div class="stat-item"><div class="stat-value">${(bytes / (1024 * 1024)).toFixed(1)} MB</div><div class="stat-label">${label}</div></div>`).join('');
    }
}

/* ---------- Actions ---------- */
function navigateToFolder(folderId, folderName) { currentFolderId = folderId; folderPathCache.push({ id: folderId, name: folderName }); renderBreadcrumbs(); loadDirectory(); }
function navigateToBreadcrumb(index) { currentFolderId = index === -1 ? null : folderPathCache[index].id; folderPathCache = index === -1 ? [] : folderPathCache.slice(0, index + 1); renderBreadcrumbs(); loadDirectory(); }
function renderBreadcrumbs() {
    if (!breadcrumbsContainer) return; breadcrumbsContainer.innerHTML = '';
    if (['shared', 'shared-out', 'trash', 'recent', 'activity'].includes(currentView)) { breadcrumbsContainer.classList.add('hidden'); return; }
    breadcrumbsContainer.classList.remove('hidden');
    const rootBtn = document.createElement('button'); rootBtn.className = `breadcrumb-item ${currentFolderId === null ? 'active' : ''}`; rootBtn.textContent = 'ROOT'; rootBtn.onclick = () => navigateToBreadcrumb(-1); breadcrumbsContainer.appendChild(rootBtn);
    folderPathCache.forEach((folder, index) => {
        const sep = document.createElement('span'); sep.className = 'breadcrumb-separator'; sep.textContent = '/'; breadcrumbsContainer.appendChild(sep);
        const btn = document.createElement('button'); btn.className = `breadcrumb-item ${index === folderPathCache.length - 1 ? 'active' : ''}`; btn.textContent = folder.name; btn.onclick = () => navigateToBreadcrumb(index); breadcrumbsContainer.appendChild(btn);
    });
}
function sortFiles(files) {
    const sorted = [...files];
    switch (currentSort) {
        case 'name-asc': return sorted.sort((a, b) => a.name.localeCompare(b.name));
        case 'name-desc': return sorted.sort((a, b) => b.name.localeCompare(a.name));
        case 'size-desc': return sorted.sort((a, b) => (b.size || 0) - (a.size || 0));
        case 'size-asc': return sorted.sort((a, b) => (a.size || 0) - (b.size || 0));
        case 'date-asc': return sorted.sort((a, b) => new Date(a.lastModified) - new Date(b.lastModified));
        default: return sorted.sort((a, b) => new Date(b.lastModified) - new Date(a.lastModified));
    }
}

async function createFolder() {
    const name = prompt('ENTER FOLDER NAME:'); if (!name || !name.trim()) return;
    notifications.showLoading('CREATING...'); const { data: { user } } = await db.auth.getUser();
    const { error } = await db.from('folders').insert({ user_id: user.id, name: name.trim(), parent_id: currentFolderId });
    notifications.hideLoading(); error ? notifications.add(`FAILED: ${error.message}`, 'error') : (notifications.add(`CREATED "${name}".`, 'success'), loadDirectory());
}
async function renameFolder(folderId, oldName) {
    const newName = prompt('NEW FOLDER NAME:', oldName); if (!newName || newName === oldName) return;
    notifications.showLoading('RENAMING...'); const { data: { user } } = await db.auth.getUser();
    const { error } = await db.from('folders').update({ name: newName }).eq('id', folderId).eq('user_id', user.id);
    notifications.hideLoading();
    if (!error) { await logAudit('rename_folder', `${oldName} -> ${newName}`); notifications.add(`RENAMED TO "${newName}".`, 'success'); loadDirectory(); }
    else notifications.add(`FAILED: ${error.message}`, 'error');
}
async function trashFolder(folderId, folderName) {
    if (!confirm(`MOVE "${folderName}" TO TRASH?`)) return;
    notifications.showLoading('MOVING TO TRASH...');
    const { error } = await db.from('folders').update({ deleted_at: new Date().toISOString() }).eq('id', folderId).eq('user_id', currentUserId);
    notifications.hideLoading();
    if (!error) { await logAudit('delete_folder', folderName); notifications.add('MOVED TO TRASH.', 'success'); loadDirectory(); }
    else notifications.add(`FAILED: ${error.message}`, 'error');
}
async function restoreFolder(folderId) {
    notifications.showLoading('RESTORING...');
    const { error } = await db.from('folders').update({ deleted_at: null, parent_id: null }).eq('id', folderId).eq('user_id', currentUserId);
    notifications.hideLoading();
    if (!error) { await logAudit('restore_folder', folderId); notifications.add('RESTORED.', 'success'); loadTrash(); }
    else notifications.add(`FAILED: ${error.message}`, 'error');
}
async function deleteFolderForever(folderId) {
    if (!confirm('DELETE THIS FOLDER PERMANENTLY? THIS CANNOT BE UNDONE.')) return;
    notifications.showLoading('DELETING PERMANENTLY...');
    const { error } = await db.from('folders').delete().eq('id', folderId).eq('user_id', currentUserId);
    notifications.hideLoading(); error ? notifications.add(`FAILED: ${error.message}`, 'error') : (notifications.add('DELETED PERMANENTLY.', 'success'), loadTrash());
}

async function trashFile(fileName) {
    notifications.showLoading('MOVING TO TRASH...'); const { data: { user } } = await db.auth.getUser();
    try {
        await api('/.netlify/functions/r2-presign', { action: 'trash', fileName, userId: user.id, folderId: currentFolderId });
        await logAudit('delete', fileName);
        notifications.hideLoading(); notifications.add('MOVED TO TRASH.', 'success'); loadDirectory();
    } catch (err) { notifications.hideLoading(); notifications.add(`FAILED: ${err.message}`, 'error'); }
}
async function restoreFile(fileName) {
    notifications.showLoading('RESTORING...'); const { data: { user } } = await db.auth.getUser();
    try {
        await api('/.netlify/functions/r2-presign', { action: 'restore', fileName, userId: user.id, newFolderId: "root" });
        await logAudit('restore', fileName);
        notifications.hideLoading(); notifications.add('RESTORED.', 'success'); loadTrash();
    } catch (err) { notifications.hideLoading(); notifications.add(`FAILED: ${err.message}`, 'error'); }
}
async function deleteForever(fileName) {
    if (!confirm(`DELETE "${fileName}" PERMANENTLY?`)) return;
    notifications.showLoading('DELETING PERMANENTLY...'); const { data: { user } } = await db.auth.getUser();
    try { await api('/.netlify/functions/r2-presign', { action: 'delete', fileName, userId: user.id, folderId: TRASH_PREFIX }); notifications.hideLoading(); notifications.add('DELETED PERMANENTLY.', 'success'); loadTrash(); }
    catch (err) { notifications.hideLoading(); notifications.add(`FAILED: ${err.message}`, 'error'); }
}
async function renameFile(oldName) {
    const newName = prompt('NEW FILE NAME:', oldName); if (!newName || newName === oldName || newName.includes('/')) return;
    notifications.showLoading('RENAMING...'); const { data: { user } } = await db.auth.getUser();
    try {
        await api('/.netlify/functions/r2-presign', { action: 'rename', fileName: oldName, newName, userId: user.id, folderId: currentFolderId });
        await logAudit('rename', `${oldName} -> ${newName}`);
        if (favoritesCache.includes(oldName)) { favoritesCache = favoritesCache.map(f => f === oldName ? newName : f); saveFavorites(); }
        notifications.hideLoading(); notifications.add(`RENAMED TO ${newName}`, 'success'); loadDirectory();
    } catch (err) { notifications.hideLoading(); notifications.add(`FAILED: ${err.message}`, 'error'); }
}
async function downloadFile(fileName) {
    notifications.showLoading('PREPARING DOWNLOAD...'); const { data: { user } } = await db.auth.getUser();
    try { const { url } = await api('/.netlify/functions/r2-presign', { action: 'download', fileName, userId: user.id, folderId: currentFolderId }); window.open(url, '_blank'); notifications.hideLoading(); notifications.add(`DOWNLOADED ${fileName}`, 'success'); }
    catch (err) { notifications.hideLoading(); notifications.add(`FAILED: ${err.message}`, 'error'); }
}

async function getPublicLink(fileName) {
    const usePassword = confirm('PROTECT THIS LINK WITH A PASSWORD?');
    let password = null;
    if (usePassword) {
        password = prompt('ENTER PASSWORD FOR THIS LINK:');
        if (!password) { notifications.add('CANCELLED.', 'info'); return; }
    }
    notifications.showLoading('GENERATING LINK...');
    const { data: { user } } = await db.auth.getUser();
    const filePath = currentFolderId ? `${user.id}/${currentFolderId}/${fileName}` : `${user.id}/${fileName}`;
    
    const { data, error } = await db.from('shared_files').insert({
        owner_id: user.id,
        shared_with_email: 'public@47cloud.local',
        file_name: fileName,
        file_path: filePath,
        folder_id: currentFolderId,
        share_password: password,
        expires_at: null
    }).select('share_token').single();

    notifications.hideLoading();
    if (error) { notifications.add(`FAILED: ${error.message}`, 'error'); return; }
    
    const link = `${window.location.origin}/share.html?token=${data.share_token}`;
    const modal = document.createElement('div');
    modal.className = 'share-modal';
    modal.innerHTML = `<div class="preview-backdrop"></div><div class="preview-content">
        <h3>PUBLIC LINK GENERATED</h3>
        <p class="form-hint">ANYONE WITH THIS LINK CAN DOWNLOAD THIS FILE.</p>
        <div class="share-link-box">
            <input type="text" value="${link}" readonly>
            <button class="primary-btn" onclick="navigator.clipboard.writeText('${link}'); this.textContent='COPIED';">COPY</button>
        </div>
        <button class="text-btn" onclick="this.closest('.share-modal').remove()">CLOSE</button>
    </div>`;
    document.body.appendChild(modal);
}

/* ---------- Sharing ---------- */
async function shareFile(fileName) {
    const targetEmail = prompt(`SHARE "${fileName}" WITH (EMAIL):`); if (!targetEmail || !targetEmail.includes('@')) return;
    const daysRaw = prompt('EXPIRY IN DAYS (EMPTY FOR NEVER):');
    let expiresAt = null; if (daysRaw && !isNaN(parseInt(daysRaw)) && parseInt(daysRaw) > 0) expiresAt = new Date(Date.now() + parseInt(daysRaw) * 86400000).toISOString();
    notifications.showLoading('SHARING...'); const { data: { user } } = await db.auth.getUser();
    const filePath = currentFolderId ? `${user.id}/${currentFolderId}/${fileName}` : `${user.id}/${fileName}`;
    const { error } = await db.from('shared_files').insert({ owner_id: user.id, shared_with_email: targetEmail.trim().toLowerCase(), file_name: fileName, file_path: filePath, folder_id: currentFolderId, expires_at: expiresAt });
    notifications.hideLoading();
    if (!error) { await logAudit('share', `${fileName} -> ${targetEmail}`); notifications.add(`SHARED WITH ${targetEmail}`, 'success'); }
    else notifications.add(`FAILED: ${error.message}`, 'error');
}
async function loadSharedFiles() {
    const { data: { user } } = await db.auth.getUser(); if (!user) return; currentUserId = user.id; notifications.bindUser(user.id);
    notifications.showLoading('LOADING...'); const { data, error } = await db.from('shared_files').select('*').eq('shared_with_email', user.email);
    notifications.hideLoading(); sharedFilesCache = error || !data ? [] : data; renderSharedFiles();
}
function renderSharedFiles() {
    if (!ui.fileList) return; ui.fileList.innerHTML = '';
    if (!sharedFilesCache.length) { ui.fileList.innerHTML = `<tr><td colspan="4"><div class="empty-state">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"></path><circle cx="9" cy="7" r="4"></circle><path d="M23 21v-2a4 4 0 0 0-3-3.87"></path><path d="M16 3.13a4 4 0 0 1 0 7.75"></path></svg>
        <h3>NO FILES SHARED WITH YOU</h3><p>FILES OTHERS SHARE WILL APPEAR HERE.</p>
    </div></td></tr>`; document.getElementById('file-count').textContent = '0 FILES'; return; }
    const now = Date.now();
    sharedFilesCache.forEach(file => {
        const expired = file.expires_at && new Date(file.expires_at).getTime() < now;
        const row = document.createElement('tr');
        row.innerHTML = `<td class="name-cell">${getFileIcon(file.file_name)}${escapeHtml(file.file_name)}</td><td>-</td><td class="muted-cell relative-time" title="${new Date(file.created_at).toLocaleString()}">${window.relativeTime(file.created_at)}</td>
            <td>${expired ? '<span class="expired-badge">EXPIRED</span>' : `<button class="action-link" data-action="download-shared" data-name="${escapeHtml(file.file_name)}" data-owner="${escapeHtml(file.owner_id)}" data-folder="${escapeHtml(file.folder_id || '')}">DOWNLOAD</button>`}</td>`;
        ui.fileList.appendChild(row);
    });
    document.getElementById('file-count').textContent = `${sharedFilesCache.length} FILES`;
}
async function loadSharedByMe() {
    const { data: { user } } = await db.auth.getUser(); if (!user) return; currentUserId = user.id; notifications.bindUser(user.id);
    notifications.showLoading('LOADING...'); const { data, error } = await db.from('shared_files').select('*').eq('owner_id', user.id);
    notifications.hideLoading(); sharedByMeCache = error || !data ? [] : data; renderSharedByMe();
}
function renderSharedByMe() {
    if (!ui.fileList) return; ui.fileList.innerHTML = '';
    if (!sharedByMeCache.length) { ui.fileList.innerHTML = `<tr><td colspan="4"><div class="empty-state">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M22 2L11 13"></path><path d="M22 2l-7 20-4-9-9-4 20-7z"></path></svg>
        <h3>YOU HAVE NOT SHARED ANYTHING</h3><p>RIGHT-CLICK A FILE TO SHARE IT.</p>
    </div></td></tr>`; document.getElementById('file-count').textContent = '0 SHARES'; return; }
    const now = Date.now();
    sharedByMeCache.forEach(share => {
        const expired = share.expires_at && new Date(share.expires_at).getTime() < now;
        const expiryText = share.expires_at ? (expired ? 'EXPIRED' : `UNTIL ${new Date(share.expires_at).toLocaleDateString()}`) : 'NO EXPIRY';
        const row = document.createElement('tr');
        row.innerHTML = `<td class="name-cell">${escapeHtml(share.file_name)}</td><td class="muted-cell">${escapeHtml(share.shared_with_email)}</td><td class="muted-cell">${expiryText}</td>
            <td><button class="action-link danger" data-action="revoke-share" data-id="${escapeHtml(share.id)}" data-name="${escapeHtml(share.file_name)}" data-email="${escapeHtml(share.shared_with_email)}">REVOKE</button></td>`;
        ui.fileList.appendChild(row);
    });
    document.getElementById('file-count').textContent = `${sharedByMeCache.length} SHARES`;
}
async function revokeShare(id, fileName, email) {
    if (!confirm(`REVOKE ACCESS FOR ${email}?`)) return;
    notifications.showLoading('REVOKING...'); const { error } = await db.from('shared_files').delete().eq('id', id).eq('owner_id', currentUserId);
    notifications.hideLoading();
    if (!error) { await logAudit('revoke_share', `${fileName} FROM ${email}`); notifications.add('REVOKED.', 'success'); loadSharedByMe(); }
    else notifications.add(`FAILED: ${error.message}`, 'error');
}
async function downloadShared(fileName, ownerId, folderId) {
    notifications.showLoading('PREPARING...');
    try { const { url } = await api('/.netlify/functions/r2-presign', { action: 'download', fileName, userId: ownerId, folderId: folderId || null }); window.open(url, '_blank'); notifications.hideLoading(); notifications.add(`DOWNLOADED ${fileName}`, 'success'); }
    catch (err) { notifications.hideLoading(); notifications.add(`FAILED: ${err.message}`, 'error'); }
}
