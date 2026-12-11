import { db } from './config.js';
import { checkSession, initAuthEvents } from './auth.js';
import { initStorageEvents, loadDirectory } from './storage.js';

/* ---------- Relative Timestamp Helper (global) ---------- */
window.relativeTime = (dateInput) => {
    if (!dateInput) return 'Unknown';
    const date = new Date(dateInput);
    const now = Date.now();
    const diff = now - date.getTime();
    const seconds = Math.floor(diff / 1000);
    const minutes = Math.floor(seconds / 60);
    const hours = Math.floor(minutes / 60);
    const days = Math.floor(hours / 24);
    if (seconds < 60) return 'just now';
    if (minutes < 60) return `${minutes}m ago`;
    if (hours < 24) return `${hours}h ago`;
    if (days === 1) return 'yesterday';
    if (days < 7) return `${days}d ago`;
    return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: date.getFullYear() !== new Date().getFullYear() ? 'numeric' : undefined });
};

/* ---------- Dark Mode ---------- */
const THEME_KEY = '47cloud_theme';
const themeToggleBtn = document.getElementById('theme-toggle-btn');
const themeToggleIcon = document.getElementById('theme-toggle-icon');
const themeToggleText = document.getElementById('theme-toggle-text');
const themeColorMeta = document.getElementById('theme-color-meta');

function applyTheme(theme) {
    const isDark = theme === 'dark';
    document.body.classList.toggle('dark', isDark);
    if (themeColorMeta) themeColorMeta.content = isDark ? '#0a0a0a' : '#fafafa';
    if (themeToggleIcon) themeToggleIcon.textContent = isDark ? '☀️' : '🌙';
    if (themeToggleText) themeToggleText.textContent = isDark ? 'Enable Light Mode' : 'Enable Dark Mode';
}

function initTheme() {
    const stored = localStorage.getItem(THEME_KEY);
    if (stored) { applyTheme(stored); return; }
    const prefersDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
    applyTheme(prefersDark ? 'dark' : 'light');
}

if (themeToggleBtn) {
    themeToggleBtn.addEventListener('click', () => {
        const isDark = document.body.classList.contains('dark');
        const newTheme = isDark ? 'light' : 'dark';
        localStorage.setItem(THEME_KEY, newTheme);
        applyTheme(newTheme);
    });
}

/* ---------- Keyboard Shortcuts ---------- */
let lastSelectedFile = null;
window.setLastSelectedFile = (file) => { lastSelectedFile = file; };

document.addEventListener('keydown', (e) => {
    const tag = document.activeElement?.tagName;
    const isTyping = tag === 'INPUT' || tag === 'TEXTAREA' || document.activeElement?.isContentEditable;

    // Search focus: "/" or Ctrl+K (not while typing)
    if (!isTyping && (e.key === '/' || (e.ctrlKey && e.key.toLowerCase() === 'k'))) {
        e.preventDefault();
        const searchInput = document.getElementById('search-input');
        if (searchInput && !document.getElementById('dashboard-section')?.classList.contains('hidden')) {
            searchInput.focus();
        }
        return;
    }

    // Escape: close overlays
    if (e.key === 'Escape') {
        const previewModal = document.getElementById('preview-modal');
        const contextMenu = document.getElementById('context-menu');
        const notificationDropdown = document.getElementById('notification-dropdown');
        if (previewModal && !previewModal.classList.contains('hidden')) {
            previewModal.classList.add('hidden');
            const previewBody = document.getElementById('preview-body');
            if (previewBody) previewBody.innerHTML = '';
        } else if (contextMenu && !contextMenu.classList.contains('hidden')) {
            contextMenu.classList.add('hidden');
        } else if (notificationDropdown && !notificationDropdown.classList.contains('hidden')) {
            notificationDropdown.classList.add('hidden');
        }
        return;
    }

    // F2: rename last selected file (not while typing)
    if (e.key === 'F2' && !isTyping && lastSelectedFile && lastSelectedFile.type === 'file') {
        e.preventDefault();
        const event = new CustomEvent('47cloud-rename', { detail: lastSelectedFile.name });
        window.dispatchEvent(event);
        return;
    }

    // Delete: delete last selected item (not while typing, not in trash view)
    if (e.key === 'Delete' && !isTyping && lastSelectedFile) {
        e.preventDefault();
        const event = new CustomEvent('47cloud-delete', { detail: lastSelectedFile });
        window.dispatchEvent(event);
    }
});

document.addEventListener('DOMContentLoaded', async () => {
    if ('serviceWorker' in navigator) {
        navigator.serviceWorker.register('/sw.js').catch((err) => console.warn('SW registration failed:', err));
    }
    initTheme();
    initStorageEvents();
    initAuthEvents(loadDirectory);

    const isLoggedIn = await checkSession();
    if (isLoggedIn) {
        loadDirectory();
        loadUserSettings();
    }

    // Settings Navigation Logic
    const navSettings = document.getElementById('nav-settings');
    const backToDashboard = document.getElementById('back-to-dashboard');
    const dashboardGrid = document.querySelector('.dashboard-grid');
    const settingsView = document.getElementById('settings-view');

    if (navSettings) {
        navSettings.addEventListener('click', (e) => {
            e.preventDefault();
            if (dashboardGrid) dashboardGrid.classList.add('hidden');
            if (settingsView) settingsView.classList.remove('hidden');
            loadUserSettings();
        });
    }

    if (backToDashboard) {
        backToDashboard.addEventListener('click', () => {
            if (settingsView) settingsView.classList.add('hidden');
            if (dashboardGrid) dashboardGrid.classList.remove('hidden');
        });
    }

    // Password Update Logic
    const passwordForm = document.getElementById('password-form');
    const passwordMessage = document.getElementById('password-message');

    if (passwordForm) {
        passwordForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            const newPass = document.getElementById('new-password').value;
            const confirmPass = document.getElementById('confirm-password').value;

            if (newPass !== confirmPass) {
                passwordMessage.textContent = 'Passwords do not match.';
                passwordMessage.style.color = '#dc2626';
                return;
            }

            passwordMessage.textContent = 'Updating...';
            passwordMessage.style.color = 'var(--muted)';

            const { error } = await db.auth.updateUser({ password: newPass });

            if (error) {
                passwordMessage.textContent = error.message;
                passwordMessage.style.color = '#dc2626';
            } else {
                passwordMessage.textContent = 'Password updated successfully.';
                passwordMessage.style.color = '#16a34a';
                passwordForm.reset();
            }
        });
    }

    // MFA Logic
    const mfaStatus = document.getElementById('mfa-status');
    const mfaEnrollBtn = document.getElementById('mfa-enroll-btn');
    const mfaUnenrollBtn = document.getElementById('mfa-unenroll-btn');
    const mfaEnrollBox = document.getElementById('mfa-enroll-box');
    const mfaSecret = document.getElementById('mfa-secret');
    const mfaCode = document.getElementById('mfa-code');
    const mfaVerifyBtn = document.getElementById('mfa-verify-btn');
    const mfaCancelBtn = document.getElementById('mfa-cancel-btn');
    let currentFactorId = null;
    let currentChallengeId = null;

    async function checkMFAStatus() {
        if (!mfaStatus) return;
        try {
            const { data, error } = await db.auth.mfa.listFactors();
            if (error) throw error;
            const totpFactors = data?.totp || [];
            if (totpFactors.length > 0) {
                currentFactorId = totpFactors[0].id;
                mfaStatus.textContent = 'Two-factor authentication is enabled.';
                mfaStatus.style.color = '#16a34a';
                mfaEnrollBtn.classList.add('hidden');
                mfaUnenrollBtn.classList.remove('hidden');
            } else {
                mfaStatus.textContent = 'Two-factor authentication is disabled.';
                mfaStatus.style.color = 'var(--muted)';
                mfaEnrollBtn.classList.remove('hidden');
                mfaUnenrollBtn.classList.add('hidden');
            }
        } catch (err) {
            mfaStatus.textContent = `Could not load 2FA status: ${err.message}`;
            mfaStatus.style.color = '#dc2626';
        }
    }

    if (mfaEnrollBtn) {
        mfaEnrollBtn.addEventListener('click', async () => {
            mfaEnrollBtn.textContent = 'Loading...';
            try {
                const { data, error } = await db.auth.mfa.enroll({
                    factorType: 'totp',
                    friendlyName: '47 Cloud Authenticator'
                });
                if (error) throw error;
                currentFactorId = data.id;
                mfaSecret.textContent = data.totp.secret;
                mfaEnrollBox.classList.remove('hidden');
                mfaEnrollBtn.classList.add('hidden');
            } catch (err) {
                alert(`Failed to enroll: ${err.message}`);
            } finally {
                mfaEnrollBtn.textContent = 'Enable 2FA';
            }
        });
    }

    if (mfaCancelBtn) {
        mfaCancelBtn.addEventListener('click', () => {
            mfaEnrollBox.classList.add('hidden');
            mfaEnrollBtn.classList.remove('hidden');
            mfaCode.value = '';
        });
    }

    if (mfaVerifyBtn) {
        mfaVerifyBtn.addEventListener('click', async () => {
            const code = mfaCode.value.trim();
            if (!code) return;
            mfaVerifyBtn.textContent = 'Verifying...';
            try {
                const { data: challengeData, error: challengeError } = await db.auth.mfa.challenge({ factorId: currentFactorId });
                if (challengeError) throw challengeError;
                currentChallengeId = challengeData.id;
                const { error: verifyError } = await db.auth.mfa.verify({
                    factorId: currentFactorId,
                    challengeId: currentChallengeId,
                    code: code
                });
                if (verifyError) throw verifyError;
                mfaEnrollBox.classList.add('hidden');
                mfaCode.value = '';
                alert('2FA enabled successfully!');
                checkMFAStatus();
            } catch (err) {
                alert(`Verification failed: ${err.message}`);
            } finally {
                mfaVerifyBtn.textContent = 'Verify and Enable';
            }
        });
    }

    if (mfaUnenrollBtn) {
        mfaUnenrollBtn.addEventListener('click', async () => {
            if (!confirm('Disable 2FA? You will need to sign in again.')) return;
            mfaUnenrollBtn.textContent = 'Disabling...';
            try {
                const { error } = await db.auth.mfa.unenroll({ factorId: currentFactorId });
                if (error) throw error;
                alert('2FA disabled.');
                checkMFAStatus();
            } catch (err) {
                alert(`Failed to disable: ${err.message}`);
            } finally {
                mfaUnenrollBtn.textContent = 'Disable 2FA';
            }
        });
    }

    // Mobile Menu Toggle Logic
    const mobileMenuToggle = document.getElementById('mobile-menu-toggle');
    const sidebar = document.querySelector('.sidebar');
    const sidebarOverlay = document.getElementById('sidebar-overlay');

    if (mobileMenuToggle && sidebar) {
        mobileMenuToggle.addEventListener('click', () => {
            sidebar.classList.toggle('mobile-open');
            if (sidebarOverlay) sidebarOverlay.classList.toggle('active');
        });
    }

    if (sidebarOverlay && sidebar) {
        sidebarOverlay.addEventListener('click', () => {
            sidebar.classList.remove('mobile-open');
            sidebarOverlay.classList.remove('active');
        });
    }

    const navItems = document.querySelectorAll('.sidebar-nav .nav-item');
    navItems.forEach(item => {
        item.addEventListener('click', () => {
            if (window.innerWidth <= 768) {
                sidebar.classList.remove('mobile-open');
                if (sidebarOverlay) sidebarOverlay.classList.remove('active');
            }
        });
    });
});

async function loadUserSettings() {
    const { data: { user } } = await db.auth.getUser();
    const emailInput = document.getElementById('settings-email');
    if (user && emailInput) {
        emailInput.value = user.email;
    }

    // Refresh MFA status when settings are opened
    try {
        const { data } = await db.auth.mfa.listFactors();
        const totpFactors = data?.totp || [];
        const mfaStatus = document.getElementById('mfa-status');
        const mfaEnrollBtn = document.getElementById('mfa-enroll-btn');
        const mfaUnenrollBtn = document.getElementById('mfa-unenroll-btn');
        if (mfaStatus && mfaEnrollBtn && mfaUnenrollBtn) {
            if (totpFactors.length > 0) {
                mfaStatus.textContent = 'Two-factor authentication is enabled.';
                mfaStatus.style.color = '#16a34a';
                mfaEnrollBtn.classList.add('hidden');
                mfaUnenrollBtn.classList.remove('hidden');
            } else {
                mfaStatus.textContent = 'Two-factor authentication is disabled.';
                mfaStatus.style.color = 'var(--muted)';
                mfaEnrollBtn.classList.remove('hidden');
                mfaUnenrollBtn.classList.add('hidden');
            }
        }
    } catch (err) {
        // Ignore MFA check errors on settings load
    }
}
