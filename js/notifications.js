import { db } from './config.js';

export const notifications = {
    overlay: null,
    dropdown: null,
    list: null,
    badge: null,
    userId: null,
    loaded: false,

    init: () => {
        notifications.overlay = document.getElementById('loading-overlay');
        notifications.dropdown = document.getElementById('notification-dropdown');
        notifications.list = document.getElementById('notification-list');
        notifications.badge = document.getElementById('notification-badge');

        const bellBtn = document.getElementById('notification-bell');
        if (bellBtn) {
            bellBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                notifications.dropdown.classList.toggle('hidden');
            });
        }

        document.addEventListener('click', (e) => {
            if (notifications.dropdown && !notifications.dropdown.contains(e.target)) {
                notifications.dropdown.classList.add('hidden');
            }
        });

        const clearBtn = document.getElementById('clear-notifications');
        if (clearBtn) {
            clearBtn.addEventListener('click', () => notifications.clear());
        }
    },

    bindUser: (userId) => {
        if (!userId || (notifications.userId === userId && notifications.loaded)) return;
        notifications.userId = userId;
        notifications.load();
    },

    async load() {
        if (!notifications.userId || !notifications.list) return;
        const { data } = await db.from('notifications')
            .select('*')
            .eq('user_id', notifications.userId)
            .order('created_at', { ascending: false })
            .limit(50);
        const { data: audit } = await db.from('audit_log')
            .select('*')
            .eq('user_id', notifications.userId)
            .eq('action', 'shared_download')
            .order('created_at', { ascending: false })
            .limit(20);

        const items = [
            ...(data || []).map(r => ({ message: r.message, type: r.type, created_at: r.created_at })),
            ...(audit || []).map(r => ({
                message: `Your file "${r.target}" was downloaded by ${r.actor_email}`,
                type: 'info',
                created_at: r.created_at,
            })),
        ].sort((a, b) => new Date(b.created_at) - new Date(a.created_at)).slice(0, 50);

        notifications.loaded = true;
        notifications.list.innerHTML = '';
        if (!items.length) {
            notifications.list.innerHTML = '<div class="notification-empty">No new notifications</div>';
            notifications.updateBadge(0);
            return;
        }
        items.slice().reverse().forEach(row => notifications.renderItem(row.message, row.type, row.created_at, false));
        notifications.updateBadge(items.length);
    },

    renderItem(message, type, createdAt, prepend = true) {
        if (!notifications.list) return;
        const emptyMsg = notifications.list.querySelector('.notification-empty');
        if (emptyMsg) emptyMsg.remove();
        const item = document.createElement('div');
        item.className = `notification-item ${type || 'info'}`;
        const text = document.createElement('p');
        text.textContent = message;
        const time = document.createElement('span');
        time.className = 'notification-time';
        time.textContent = new Date(createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
        item.appendChild(text);
        item.appendChild(time);
        if (prepend) notifications.list.prepend(item);
        else notifications.list.appendChild(item);
    },

    updateBadge(count) {
        if (!notifications.badge) return;
        if (count > 0) {
            notifications.badge.textContent = count;
            notifications.badge.classList.remove('hidden');
        } else {
            notifications.badge.classList.add('hidden');
            notifications.badge.textContent = '0';
        }
    },

    async add(message, type = 'info') {
        notifications.renderItem(message, type, new Date().toISOString(), true);
        const count = notifications.list ? notifications.list.querySelectorAll('.notification-item').length : 0;
        notifications.updateBadge(count);
        if (notifications.userId) {
            await db.from('notifications').insert({ user_id: notifications.userId, message, type });
        }
    },

    async clear() {
        if (notifications.userId) {
            await db.from('notifications').delete().eq('user_id', notifications.userId);
        }
        await notifications.load();
    },

    showLoading: (message = 'Processing...') => {
        if (notifications.overlay) {
            document.getElementById('loading-message').textContent = message;
            notifications.overlay.classList.remove('hidden');
        }
    },

    hideLoading: () => {
        if (notifications.overlay) notifications.overlay.classList.add('hidden');
    }
};
