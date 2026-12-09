"use strict";

window.gdo ??= {};
window.gdo.online ??= {};
Object.assign(window.gdo.online, {
    initMap: function() {
        const element = document.getElementById('online-map');
        const leaflet = window.L;
        if (!element || !leaflet) {
            return;
        }
        // gdo_init may run again after an XHR update. Leaflet may bind a DOM
        // container only once; a replaced container has no _leaflet_id.
        if (element._leaflet_id) {
            return;
        }

        let users = [];
        try {
            users = JSON.parse(element.dataset.users || '[]');
        } catch (_) {
            return;
        }

        const map = leaflet.map(element).setView([20, 0], 2);
        leaflet.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
            attribution: '&copy; OpenStreetMap contributors'
        }).addTo(map);

        const bounds = [];
        users.forEach((user) => {
            const point = [user.lat, user.lng];
            bounds.push(point);
            const profile = document.createElement('span');
            if (user.avatar) {
                const avatar = document.createElement('img');
                avatar.src = user.avatar;
                avatar.alt = '';
                avatar.className = 'online-map-avatar';
                profile.append(avatar);
            }
            const profileLink = document.createElement('a');
            profileLink.href = user.profile_url;
            profileLink.textContent = user.name;
            profile.append(profileLink);
            leaflet.marker(point)
                .addTo(map)
                .bindPopup(profile);
        });

        if (bounds.length) {
            map.fitBounds(bounds, {padding: [32, 32], maxZoom: 14});
        }
    }
});
