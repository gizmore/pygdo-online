import json

from gdo.base.Application import Application
from gdo.base.Cache import Cache
from gdo.base.GDO_Module import GDO_Module
from gdo.base.GDT import GDT
from gdo.base.Trans import t
from gdo.base.Util import module_enabled
from gdo.base.util.href import href
from gdo.core.GDO_User import GDO_User
from gdo.core.GDT_Bool import GDT_Bool
from gdo.core.GDT_String import GDT_String
from gdo.ui.GDT_Page import GDT_Page
from gdo.ui.GDT_Link import GDT_Link
from gdo.user.module_user import module_user
from gdo.date.Time import Time
from gdo.date.GDT_Duration import GDT_Duration

from redis.exceptions import RedisError


class GDT_OnlineRefreshInterval(GDT_Duration):

    @staticmethod
    def minimum_for(user: GDO_User) -> float:
        if user.has_permission('owner'):
            return 0.5
        return 1 if user.has_permission('admin') else 5

    def validate(self, val: str | None) -> bool:
        # Validate the submitted duration, not the field's old value ($set).
        if not GDT_String.validate(self, val):
            return False
        minimum = self.minimum_for(GDO_User.current())
        if self.to_value(val) < minimum:
            return self.error('err_int_min', (minimum,))
        return True


class module_online(GDO_Module):

    REDIS_USERS = 'online:users'
    REDIS_READY = 'online:users:ready'
    REDIS_GUESTS = 'online:guests'
    REDIS_COUNT = 'online:counts:v1'
    REDIS_STREAM_VIEWERS = 'video:stream:viewers:v1'

    def __init__(self):
        super().__init__()
        self._priority = 40

    def gdo_friendencies(self) -> list:
        return [
            'maps',
        ]

    def gdo_dependencies(self) -> list:
        return [
            'user',
        ]

    def gdo_module_config(self) -> list[GDT]:
        return [
            GDT_Bool('show_userlist').not_null().initial('1'),
            GDT_Duration('online_refresh_interval').not_null().min(1).initial('20s'),
            GDT_Duration('online_count_cache_duration').not_null().min(1).units(2, True).initial('4s 777ms'),
        ]

    def cfg_show_userlist(self) -> bool:
        return self.get_config_value('show_userlist')

    def gdo_user_settings(self) -> list[GDT]:
        return [GDT_OnlineRefreshInterval('online_user_refresh_interval').not_null().units(2, True).initial('10s')]

    def refresh_interval(self, user: GDO_User) -> float:
        if user.is_ghost() or user.is_type('guest'):
            return self.get_config_value('online_refresh_interval')
        return max(GDT_OnlineRefreshInterval.minimum_for(user),
                   user.get_setting_value('online_user_refresh_interval'))

    def gdo_init(self):
        Application.EVENTS.subscribe('user_setting_last_activity_changed', self.on_last_activity_changed)
        Application.EVENTS.subscribe('user_presence_seen', self.on_presence_seen)
        Application.EVENTS.subscribe('user_logout', self.on_user_logout)
        Application.EVENTS.subscribe('user_request', self.on_http_request)

    def gdo_subscribe_events(self):
        self.subscribe('web_heartbeat', self.on_web_heartbeat)

    async def on_web_heartbeat(self, user: GDO_User, topics, data):
        if 'online' in topics and self.cfg_show_userlist():
            data['online'] = self.online_counts()

    def on_http_request(self, user: GDO_User):
        """Track only existing HTTP sessions whose cookie was returned."""
        from gdo.core.GDO_Session import GDO_Session
        if not Application.has_session():
            return
        session = Application.get_session()
        if not session or not session.is_persisted():
            return
        cookie = Application.get_cookie(Application.config('sess.name', GDO_Session.COOKIE_NAME) or GDO_Session.COOKIE_NAME)
        if cookie not in (GDO_Session.DEFAULT_COOKIE, session.cookie_value()):
            return
        if redis := Cache.RCACHE:
            try:
                if user.is_ghost():
                    redis.zadd(self.REDIS_GUESTS, {str(session.get_id()): Application.TIME})
                    redis.expire(self.REDIS_GUESTS, max(60, int(module_user.instance().cfg_activity_accuracy()) * 2))
                else:
                    redis.zrem(self.REDIS_GUESTS, str(session.get_id()))
            except RedisError:
                pass

    def online_guest_count(self) -> int | None:
        redis = Cache.RCACHE
        if redis is None:
            return None
        try:
            cut = Time.get_time(module_user.instance().get_activity_cut_date())
            redis.zremrangebyscore(self.REDIS_GUESTS, '-inf', f'({cut}')
            return len(redis.zrangebyscore(self.REDIS_GUESTS, cut, '+inf'))
        except RedisError:
            return None

    def online_counts(self) -> dict:
        """Share a short-lived count across web workers; Redis is optional."""
        redis = Cache.RCACHE
        if redis is not None:
            try:
                cached = redis.get(self.REDIS_COUNT)
                if cached:
                    data = json.loads(cached)
                    if (isinstance(data, dict) and type(data.get('users')) is int and
                            (data.get('guests') is None or type(data.get('guests')) is int) and
                            'guests' in data and 'stream_viewers' in data and
                            (data['stream_viewers'] is None or
                             (type(data['stream_viewers']) is int and 0 <= data['stream_viewers'] <= 16))):
                        return data
            except (RedisError, ValueError, TypeError, UnicodeDecodeError):
                pass
        counts = {'users': len(self.online_users()), 'guests': self.online_guest_count(),
                  'stream_viewers': self.stream_viewer_count()}
        if redis is not None:
            try:
                redis.set(self.REDIS_COUNT, json.dumps(counts), px=max(1, round(self.get_config_value('online_count_cache_duration') * 1000)))
            except RedisError:
                pass
        return counts

    def stream_viewer_count(self) -> int | None:
        """Read Dog's expiring, anonymous web-player count; absent is unknown."""
        if Cache.RCACHE is None:
            return None
        try:
            value = Cache.RCACHE.get(self.REDIS_STREAM_VIEWERS)
            if value is None:
                return None
            count = int(value)
            return count if 0 <= count <= 16 else None
        except (RedisError, ValueError, TypeError, UnicodeDecodeError):
            return None

    def gdo_load_scripts(self, page: 'GDT_Page'):
        self.add_js('js/pygdo-online.js')
        self.add_css('css/pygdo-online.css')
        if module_enabled('maps'):
            self.add_js('js/pygdo-online-map.js')

    def on_last_activity_changed(self, user: GDO_User, val):
        """Refresh a primary user's Redis presence entry.

        Persisted activity provides a fallback when Redis is unavailable.
        """
        if user.gdo_val('user_link') is None:
            self.redis_set_online(user.get_id(), Time.get_time(val))

    def on_presence_seen(self, user: GDO_User, timestamp):
        if user.gdo_val('user_link') is None:
            self.redis_set_online(user.get_id(), timestamp)

    async def on_user_logout(self, user: GDO_User):
        if user.gdo_val('user_link') is None:
            self.redis_remove_online(user.get_id())

    def on_clear_cache(self):
        """Forget the presence index; the next read warms it from SQL."""
        if redis := Cache.RCACHE:
            try:
                redis.delete(self.REDIS_USERS, self.REDIS_READY, self.REDIS_GUESTS, self.REDIS_COUNT)
            except RedisError:
                pass

    @staticmethod
    def redis_enabled() -> bool:
        return Cache.RCACHE is not None

    def redis_ready_ttl(self) -> int:
        """Periodically re-warm after a Redis reset without per-request SQL."""
        return max(60, int(module_user.instance().cfg_activity_accuracy()) * 2)

    def redis_mark_ready(self):
        if redis := Cache.RCACHE:
            redis.set(self.REDIS_READY, b'1', ex=self.redis_ready_ttl())

    def redis_set_online(self, user_id: str, score: float):
        if redis := Cache.RCACHE:
            try:
                redis.zadd(self.REDIS_USERS, {str(user_id): score}, gt=True)
                return True
            except RedisError:
                return False
        return False

    def redis_remove_online(self, user_id: str):
        if redis := Cache.RCACHE:
            try:
                redis.zrem(self.REDIS_USERS, str(user_id))
            except RedisError:
                pass

    def online_users_sql(self, cut: str) -> list[GDO_User]:
        return [
            user for user in GDO_User.table().with_settings_result([('last_activity', '>=', cut)])
            if user.gdo_val('user_link') is None
        ]

    def online_users_redis(self, cut: str) -> list[GDO_User] | None:
        """Read online primary account ids from Redis, or ``None`` on failure."""
        redis = Cache.RCACHE
        if redis is None:
            return None
        try:
            if not redis.exists(self.REDIS_READY):
                # Redis has just started or was cleared: use the durable
                # setting once, then all later page requests are Redis-only.
                users = self.online_users_sql(cut)
                for user in users:
                    if not self.redis_set_online(user.get_id(), Time.get_time(user.get_setting_val('last_activity'))):
                        return None
                self.redis_mark_ready()
                return users

            cut_score = Time.get_time(cut)
            redis.zremrangebyscore(self.REDIS_USERS, '-inf', f'({cut_score}')
            ids = redis.zrangebyscore(self.REDIS_USERS, cut_score, '+inf')
            users = []
            for user_id in ids:
                if isinstance(user_id, bytes):
                    user_id = user_id.decode()
                if (user := GDO_User.table().get_by_aid(str(user_id))) and user.gdo_val('user_link') is None:
                    users.append(user)
            return users
        except RedisError:
            return None

    def online_users(self) -> list[GDO_User]:
        """Return active primary accounts, not their linked connector identities."""
        cut = module_user.instance().get_activity_cut_date()
        if self.redis_enabled() and (users := self.online_users_redis(cut)) is not None:
            return users
        return self.online_users_sql(cut)

    def online_users_with_positions(self) -> list[dict]:
        """Return the current online users that have a stored map position."""
        from gdo.maps.GDO_UserPos import GDO_UserPos

        positions = {}
        for position in GDO_UserPos.table().select().order('up_created DESC').exec():
            positions.setdefault(position.gdo_val('up_user'), position)
        users = []
        for user in self.online_users():
            if position := positions.get(user.get_id()):
                users.append({
                    'name': user.get_name_sid(),
                    'profile_url': href('user', 'profile', f'&for={user.get_name_sid()}'),
                    'avatar': self.avatar_href(user),
                    'lat': float(position.gdo_val('up_pos_lat')),
                    'lng': float(position.gdo_val('up_pos_lng')),
                })
        return users

    @staticmethod
    def avatar_href(user: GDO_User) -> str | None:
        if not module_enabled('avatar'):
            return None
        from gdo.avatar.GDT_Avatar import GDT_Avatar
        return GDT_Avatar('avatar').for_user(user).href_render()

    def gdo_init_sidebar(self, page: 'GDT_Page'):
        """
        Put the who is online into a page bar.
        """
        if self.cfg_show_userlist():
            counts = self.online_counts()
            count, guests = counts['users'], counts['guests']
            guests = guests if guests is not None else '?'
            page._left_bar.add_field(
                GDT_Link().href(self.href('users', format='json')).text('online_sidebar_users_and_guests', (count, guests)).icon('users')
                .attr('data-online-counter', str(count)).attr('data-online-guests', str(guests))
                .attr('data-online-guest-label', t('online_guest_label'))
                .attr('data-online-refresh-ms', str(round(self.refresh_interval(GDO_User.current()) * 1000))).attr(
                    'onclick', 'return gdo.online.openUsers(this.href);'
                )
            )
        if module_enabled('maps'):
            page._left_bar.add_field(GDT_Link().icon('map').href(self.href('map')).text('mt_online_map'))
