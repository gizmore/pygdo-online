window.gdo ??= {};
window.gdo.online ??= {};
Object.assign(window.gdo.online, {
    gdo_init: function() {
        this.initMap?.();
        const link = document.querySelector('[data-online-counter]');
        if (link) {
            const interval = Number(link.dataset.onlineRefreshMs);
            window.gdo.heartbeat?.subscribe('online', interval, (counts) => this.refreshCount(counts));
        }
    },
    openUsers: function(url) {
        const popup = document.getElementById('online-user-popup') || document.body.appendChild(document.createElement('dialog'));
        popup.id = 'online-user-popup';
        popup.className = 'online-user-popup';
        popup.innerHTML = '<button class="online-user-popup-close" aria-label="Close">×</button><div class="online-user-grid"><div class="online-user-members">Loading…</div></div>';
        popup.querySelector('.online-user-popup-close').onclick = () => popup.close();
        const sidebar = document.querySelector('[data-online-counter]');
        const roster = popup.querySelector('.online-user-members');
        const guests = document.createElement('div');
        guests.className = 'online-guest-tile';
        const portrait = document.createElement('span');
        portrait.className = 'online-guest-portrait';
        const avatar = document.createElement('span');
        avatar.className = 'online-guest-avatar';
        avatar.setAttribute('aria-hidden', 'true');
        const label = document.createElement('span');
        label.textContent = sidebar?.dataset.onlineGuestLabel || 'Guests';
        const badge = document.createElement('span');
        badge.className = 'gdt-badge';
        badge.id = 'online-popup-guest-count';
        badge.textContent = sidebar?.dataset.onlineGuests ?? '?';
        portrait.append(avatar, badge);
        guests.append(portrait, label);
        popup.querySelector('.online-user-grid').append(guests);
        popup.showModal();
        fetch(url).then((response) => {
            if (!response.ok) throw new Error('Could not load online users');
            return response.json();
        }).then((payload) => {
            const users = Array.isArray(payload.data) ? payload.data : [];
            roster.replaceChildren();
            for (const user of users) {
                const profile = document.createElement('a');
                profile.className = 'gdt-link';
                profile.href = user.profile;
                if (user.avatar) {
                    const icon = document.createElement('span');
                    icon.className = 'gdo-avatar';
                    const image = document.createElement('img');
                    image.src = user.avatar;
                    image.alt = '';
                    icon.append(image);
                    profile.append(icon, ' ');
                }
                profile.append(user.name);
                roster.append(profile);
            }
        }).catch(() => {
            roster.textContent = 'Could not load online users.';
        });
        return false;
    },
    refreshCount: function(counts) {
        const link = document.querySelector('[data-online-counter]');
        if (!link || !Number.isInteger(counts?.users)) return;
        const previous = link.dataset.onlineCounter;
        const previousGuests = link.dataset.onlineGuests;
        const guests = Number.isInteger(counts.guests) ? String(counts.guests) : '?';
        const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const pattern = new RegExp('\\(' + escape(previous) + '\\+' + escape(previousGuests) + '\\)');
        const walker = document.createTreeWalker(link, NodeFilter.SHOW_TEXT);
        while (walker.nextNode()) {
            const node = walker.currentNode;
            if (pattern.test(node.nodeValue)) {
                node.nodeValue = node.nodeValue.replace(pattern, () => '(' + counts.users + '+' + guests + ')');
                link.dataset.onlineCounter = String(counts.users);
                link.dataset.onlineGuests = guests;
                const badge = document.getElementById('online-popup-guest-count');
                if (badge) badge.textContent = guests;
                break;
            }
        }
    },
});
