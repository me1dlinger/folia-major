import { useCallback } from 'react';
import { create } from 'zustand';
import {
    isTrackSortDirection,
    isTrackSortField,
    type TrackSortDirection,
    type TrackSortField,
} from '../../../utils/trackSorting';
import { defaultTrackSortForScope, type TrackSortChoice, type TrackSortScope } from './trackSortScope';

// src/library/core/trackSort/useTrackListSortStore.ts
// Navidrome / 在线集合曲目列表的排序选择（字段 + 方向），比照 feishin 的曲目排序。
// **每个列表自己一份**：存储里是一张 scope → 选择 的表（scope 见 trackSortScopeOf），
// 在哪个列表改排序只影响那个列表，别的列表不受影响；没有记录的 scope 用它的默认
// （专辑＝音轨号升序，其余＝标题升序）。
// 与本地文件夹列表的 useLocalTrackSortStore 分开：那套认本地字段（filePath / 修改时间）。

const TRACK_SORT_SCOPES_STORAGE_KEY = 'folia_track_sort_scopes';
/** 一张表最多记多少个 scope：超过就丢最早记下的那些（专辑/歌单再多也撑不爆存储）。 */
const MAX_SCOPES = 400;

const isChoice = (value: unknown): value is TrackSortChoice => {
    const candidate = value as { field?: unknown; direction?: unknown } | null;
    return Boolean(candidate) && isTrackSortField(candidate?.field) && isTrackSortDirection(candidate?.direction);
};

const readChoices = (): Record<string, TrackSortChoice> => {
    if (typeof window === 'undefined') return {};
    try {
        const parsed: unknown = JSON.parse(localStorage.getItem(TRACK_SORT_SCOPES_STORAGE_KEY) || '{}');
        if (!parsed || typeof parsed !== 'object') return {};
        const choices: Record<string, TrackSortChoice> = {};
        for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
            if (isChoice(value)) choices[key] = { field: value.field, direction: value.direction };
        }
        return choices;
    } catch (e) {
        console.warn('[TrackListSort] Failed to read the per-list sort choices:', e);
        return {};
    }
};

const writeChoices = (choices: Record<string, TrackSortChoice>) => {
    if (typeof window === 'undefined') return;
    try {
        const entries = Object.entries(choices);
        const capped = entries.length > MAX_SCOPES ? Object.fromEntries(entries.slice(entries.length - MAX_SCOPES)) : choices;
        localStorage.setItem(TRACK_SORT_SCOPES_STORAGE_KEY, JSON.stringify(capped));
    } catch (e) {
        console.warn('[TrackListSort] Failed to save the per-list sort choices:', e);
    }
};

/** 落定一个 scope 的选择；写的时候就顺手存盘。 */
const withChoice = (
    choices: Record<string, TrackSortChoice>,
    scope: TrackSortScope,
    patch: Partial<TrackSortChoice>,
): Record<string, TrackSortChoice> => {
    const current = choices[scope.key] ?? defaultTrackSortForScope(scope);
    const next = {
        ...choices,
        [scope.key]: { field: patch.field ?? current.field, direction: patch.direction ?? current.direction },
    };
    writeChoices(next);
    return next;
};

type TrackListSortState = {
    /** scope key → 这个列表自己选的排序。 */
    choices: Record<string, TrackSortChoice>;
    /** 某个列表当前的排序（没记过就是它的默认）。 */
    choiceFor: (scope: TrackSortScope) => TrackSortChoice;
    setField: (scope: TrackSortScope, field: TrackSortField) => void;
    setDirection: (scope: TrackSortScope, direction: TrackSortDirection) => void;
    toggleDirection: (scope: TrackSortScope) => void;
    /** 从存储重新读一遍（探针模拟重启时用）。 */
    hydrate: () => void;
};

export const useTrackListSortStore = create<TrackListSortState>((set, get) => ({
    choices: readChoices(),
    choiceFor: (scope) => get().choices[scope.key] ?? defaultTrackSortForScope(scope),
    setField: (scope, field) => set(state => ({ choices: withChoice(state.choices, scope, { field }) })),
    setDirection: (scope, direction) => set(state => ({ choices: withChoice(state.choices, scope, { direction }) })),
    toggleDirection: (scope) => {
        const current = get().choiceFor(scope);
        set(state => ({ choices: withChoice(state.choices, scope, { direction: current.direction === 'asc' ? 'desc' : 'asc' }) }));
    },
    hydrate: () => set({ choices: readChoices() }),
}));

export type TrackListSort = {
    field: TrackSortField;
    direction: TrackSortDirection;
    setField: (field: TrackSortField) => void;
    setDirection: (direction: TrackSortDirection) => void;
};

/** 一个曲目列表的排序：读它自己那份，改也只改它自己那份。 */
export const useTrackListSort = (scope: TrackSortScope): TrackListSort => {
    const choice = useTrackListSortStore(state => state.choices[scope.key] ?? defaultTrackSortForScope(scope));
    const scopeKey = scope.key;
    const scopeKind = scope.kind;
    const setField = useCallback((field: TrackSortField) => {
        useTrackListSortStore.getState().setField({ key: scopeKey, kind: scopeKind }, field);
    }, [scopeKey, scopeKind]);
    const setDirection = useCallback((direction: TrackSortDirection) => {
        useTrackListSortStore.getState().setDirection({ key: scopeKey, kind: scopeKind }, direction);
    }, [scopeKey, scopeKind]);
    return { field: choice.field, direction: choice.direction, setField, setDirection };
};