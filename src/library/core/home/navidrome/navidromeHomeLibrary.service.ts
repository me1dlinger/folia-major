import type { NavidromeConfig, SubsonicAlbum, SubsonicArtist, SubsonicPlaylist, SubsonicSong } from '../../../../types/navidrome';
import type { NavidromeSongListType } from '../../collection/navidromeSongLists';
import { compareNavidromeSongListSongs, pickNavidromeSongListAlbums } from '../../collection/navidromeSongLists';
import type { LibraryNavidromeHomeResource, LibraryNavidromeHomeSnapshot } from '../homeModel.contract';
import { EMPTY_NAVIDROME_HOME_DATA, EMPTY_NAVIDROME_SONG_LISTS } from './navidromeHomeModel';
import { readNavidromeSectionTrackLimit, useNavidromeUiSettingsStore } from '../../../../stores/useNavidromeUiSettingsStore';

// src/library/core/home/navidrome/navidromeHomeLibrary.service.ts
// Navidrome 首页概览的读取（原 suites/grid/home/useNavidromeGridLibrary 的请求部分）：字母序专辑按页读完
// （每页 500，最多 20 页），最近添加 / 最近播放各取 500（保持服务器顺序），再并行取歌单、歌手、100 首随机歌、
// 收藏的歌。每次 load 先重读服务器配置（设置里改了配置，下次进 Navidrome 页签就生效），领一个 generation，
// 旧的读取晚到时丢掉。上游经注入的 deps（默认装配在 navidromeHomeLibraryDeps）。
// 资源由首页宿主持有（library/app/useLibraryHomeResources），显示 Navidrome 页签的 surface 挂载时 ensure：
// 换 suite 时新 surface 的 ensure 不会再读；宿主在离开 Navidrome 页签或首页时 invalidate，下次进来重读
// （与原先「每次进页签都重新请求」一致）。

export const NAVIDROME_ALBUM_PAGE_SIZE = 500;
export const NAVIDROME_MAX_ALBUM_PAGES = 20;
export const NAVIDROME_RECENT_ALBUM_LIMIT = 500;
export const NAVIDROME_RANDOM_SONG_COUNT = 100;

export type NavidromeHomeLibraryDeps = {
    getConfig(): NavidromeConfig | null;
    getAlbumList2(config: NavidromeConfig, type: 'alphabeticalByName' | 'newest' | 'recent' | 'frequent' | 'random', size: number, offset?: number): Promise<SubsonicAlbum[]>;
    /** 读一张专辑的详情（含歌曲）：把「按单曲列表显示」的三个分区摊平成歌曲用。 */
    getAlbum(config: NavidromeConfig, id: string): Promise<SubsonicAlbum | null>;
    /** 全部歌曲的一页（search3 空查询）：给「曲目」分区的横向卡条用，不读全库。 */
    getAllSongs(config: NavidromeConfig, pageSize: number, maxPages: number): Promise<SubsonicSong[]>;
    getPlaylists(config: NavidromeConfig): Promise<SubsonicPlaylist[]>;
    getArtists(config: NavidromeConfig): Promise<SubsonicArtist[]>;
    getRandomSongs(config: NavidromeConfig, size: number): Promise<SubsonicSong[]>;
    getStarred2(config: NavidromeConfig): Promise<SubsonicSong[]>;
};

/** 读完全部字母序专辑：某一页不满一页就停；读取作废时不再请求后面的页。 */
export const loadAllNavidromeAlbums = async (
    deps: Pick<NavidromeHomeLibraryDeps, 'getAlbumList2'>,
    config: NavidromeConfig,
    isCurrent: () => boolean = () => true,
): Promise<SubsonicAlbum[]> => {
    const albums: SubsonicAlbum[] = [];
    for (let page = 0; page < NAVIDROME_MAX_ALBUM_PAGES && isCurrent(); page += 1) {
        const pageAlbums = await deps.getAlbumList2(config, 'alphabeticalByName', NAVIDROME_ALBUM_PAGE_SIZE, page * NAVIDROME_ALBUM_PAGE_SIZE);
        albums.push(...pageAlbums);
        if (pageAlbums.length < NAVIDROME_ALBUM_PAGE_SIZE) break;
    }
    return albums;
};

/**
 * 把一个分区摊平成歌曲列表：从服务器给的专辑顺序里挑几张（按专辑的歌曲数累计到「单曲列表最多显示」就停，
 * 见 pickNavidromeSongListAlbums），读详情后按这个分区的固定规则排序、截断。
 */
export const loadNavidromeSongList = async (
    deps: Pick<NavidromeHomeLibraryDeps, 'getAlbum'>,
    config: NavidromeConfig,
    albums: readonly SubsonicAlbum[],
    type: NavidromeSongListType,
): Promise<SubsonicSong[]> => {
    const limit = readNavidromeSectionTrackLimit();
    const wanted = pickNavidromeSongListAlbums(albums, limit);
    const details = await Promise.all(wanted.map(album => deps.getAlbum(config, album.id)));
    return details
        .flatMap(album => album?.song ?? [])
        .sort((left, right) => compareNavidromeSongListSongs(type, left, right))
        .slice(0, limit);
};

export const createNavidromeHomeLibrary = (deps: NavidromeHomeLibraryDeps): LibraryNavidromeHomeResource => {
    let snapshot: LibraryNavidromeHomeSnapshot = { config: deps.getConfig(), isLoading: false, data: EMPTY_NAVIDROME_HOME_DATA };
    let generation = 0;
    /** 作废之后发起过读取（正在读或已经读完）：ensure 不再读。 */
    let requested = false;
    let inFlight: Promise<void> = Promise.resolve();
    const listeners = new Set<() => void>();

    const commit = (next: LibraryNavidromeHomeSnapshot) => {
        snapshot = next;
        listeners.forEach(listener => listener());
    };

    const resource: LibraryNavidromeHomeResource = {
        getSnapshot: () => snapshot,
        subscribe: (listener) => {
            listeners.add(listener);
            return () => {
                listeners.delete(listener);
            };
        },
        load: () => {
            requested = true;
            inFlight = load();
            return inFlight;
        },
        ensure: () => (requested ? inFlight : resource.load()),
        invalidate: () => {
            requested = false;
        },
    };

    /** 读一次概览：先重读配置，领一个 generation，作废的读取不再写入。 */
    async function load(): Promise<void> {
        const ticket = ++generation;
        const isCurrent = () => ticket === generation;
        const config = deps.getConfig();
        if (!config) {
            commit({ config: null, isLoading: false, data: EMPTY_NAVIDROME_HOME_DATA });
            return;
        }
        commit({ ...snapshot, config, isLoading: true });
        try {
            const albums = await loadAllNavidromeAlbums(deps, config, isCurrent);
            if (!isCurrent()) return;
            const [
                recentlyAddedAlbums,
                recentlyPlayedAlbums,
                mostPlayedAlbums,
                playlists,
                artists,
                randomSongs,
                favoriteSongs,
            ] = await Promise.all([
                deps.getAlbumList2(config, 'newest', NAVIDROME_RECENT_ALBUM_LIMIT),
                deps.getAlbumList2(config, 'recent', NAVIDROME_RECENT_ALBUM_LIMIT),
                deps.getAlbumList2(config, 'frequent', NAVIDROME_RECENT_ALBUM_LIMIT),
                deps.getPlaylists(config),
                deps.getArtists(config),
                deps.getRandomSongs(config, NAVIDROME_RANDOM_SONG_COUNT),
                deps.getStarred2(config),
            ]);
            if (!isCurrent()) return;
            // 「按单曲列表显示」打开时，这三个分区还要各自的歌曲（摊平后按固定规则排好、已截断）。
            const songLists = useNavidromeUiSettingsStore.getState().sectionsAsTracks
                ? {
                    'recently-added': await loadNavidromeSongList(deps, config, recentlyAddedAlbums, 'recently-added'),
                    'recently-played': await loadNavidromeSongList(deps, config, recentlyPlayedAlbums, 'recently-played'),
                    'most-played': await loadNavidromeSongList(deps, config, mostPlayedAlbums, 'most-played'),
                }
                : EMPTY_NAVIDROME_SONG_LISTS;
            if (!isCurrent()) return;
            // 「曲目」分区的横向卡条：只读一页（上限就是「单曲列表最多显示」），全库留给全屏列表。
            const allSongsPreview = await deps.getAllSongs(config, readNavidromeSectionTrackLimit(), 1);
            if (!isCurrent()) return;
            commit({
                config,
                isLoading: false,
                data: { albums, recentlyAddedAlbums, recentlyPlayedAlbums, mostPlayedAlbums, playlists, artists, randomSongs, favoriteSongs, songLists, allSongsPreview },
            });
        } catch (error) {
            if (!isCurrent()) return;
            console.error('[LibraryHome] Failed to load the Navidrome overview:', error);
            commit({ ...snapshot, isLoading: false });
        }
    }

    return resource;
};
