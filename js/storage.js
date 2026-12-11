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

const previewModal = document.getElementById('preview-modal');
const previewTitle = document.getElementById('preview-title');
const previewBody = document.getElementById('preview-body');
const previewClose = document.getElementById('preview-close');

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
let currentViewMode = 'table'; // 'table' or 'grid'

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
async function uploadFiles(fileListObj) {
    const files = Array.from(fileListObj || []);
    if (!files.length) return;
    showUploadPanel();
    const { data: { user } } = await db.auth.getUser();
    let used = allUserFilesCache.reduce((s, f) => s + (f.size || 0), 0);
    let succeeded = 0;
    for (const file of files) {
        if (file.size > MAX_BYTES) { notifications.add(`${file.name} IS LARGER THAN 5 GB.`, 'error'); continue; }
        if (used + file.size > QUOTA_BYTES) { notifications.add(`${file.name} EXCEEDS YOUR 1 GB QUOTA.`, 'error'); continue; }
        const row = createUploadRow(file.name);
        try {
            const { url } = await api('/.netlify/functions/r2-presign', { action: 'upload', fileName: file.name, userId: user.id, folderId: currentFolderId, fileSize: file.size });
            await putWithProgress(url, file, (p) => setProgress(row, p));
            
            // Generate and upload thumbnail
            const thumbData = await generateThumbnail(file);
            if (thumbData) {
                const thumbBlob = await (await fetch(thumbData)).blob();
                const thumbKey = `${user.id}/${THUMB_PREFIX}/${file.name}.jpg`;
                const thumbRes = await fetch(url.replace(file.name, `${THUMB_PREFIX}/${file.name}.jpg`), { method: 'PUT', body: thumbBlob, headers: { 'Content-Type': 'image/jpeg' } }).catch(() => null);
            }

            markRow(row, true, '100%'); used += file.size; succeeded++;
        } catch (err) { markRow(row, false, 'FAILED'); notifications.add(`FAILED: ${file.name} - ${err.message}`, 'error'); }
    }
    if (succeeded > 0) { notifications.add(`${succeeded} FILE(S) UPLOADED.`, 'success'); loadDirectory(); }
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
selectAllCheckbox?.addEventListener('change', (e) => {
    const rows = currentViewMode === 'table' ? ui.fileList.querySelectorAll('tr[data-type]') : gridViewContainer.querySelectorAll('.grid-item[data-type]');
    rows.forEach(row => {
        const cb = row.querySelector('.row-checkbox') || row.querySelector('.grid-checkbox');
        const type = row.dataset.type;
        const id = row.dataset.id;
        const name = row.dataset.name;
        toggleSelection(type, id, name, cb);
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
        btn.classList
