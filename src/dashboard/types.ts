/**
 * The Dashboard's two contracts.
 *
 * DashboardSnapshot: what the server-only loader reads from Supabase, already
 * stripped to the columns the numbers need. Never contains a tree slug, tree
 * name, notes, photo path, PIN, IP or user agent.
 *
 * DashboardView: what the pure metrics function makes of a snapshot for one
 * time window. Everything the UI shows comes from here or from the catalog;
 * the UI does no arithmetic of its own beyond formatting.
 */

import type { EventKey, MetricKey } from './catalog';

// ---------------------------------------------------------------- snapshot

export interface WishlistRow {
  firstName: string;
  lastName: string;
  email: string;
  /** ISO 3166-1 alpha-2, or null for rows from before the country column. */
  country: string | null;
  /** ISO timestamp. */
  createdAt: string;
}

export interface UserRow {
  id: string;
  /** Used only to recognise the automated tests' throwaway accounts; never shown. */
  email: string | null;
  createdAt: string;
}

/** Trees made through the product: the imported ones are filtered out in the query. */
export interface TreeRow {
  id: string;
  ownerId: string;
  createdAt: string;
  deletedAt: string | null;
  /** Set once the purge has taken the tree: it no longer holds its owner's place. */
  purgeClaimedAt: string | null;
}

/** Photos of the trees in `trees` only. */
export interface PhotoRow {
  treeId: string;
  createdAt: string;
}

export type SizesReading =
  | { state: 'ok'; dbBytes: number; storageBytes: number }
  /** The sizes function does not exist yet: the migration is not applied. */
  | { state: 'missing' }
  | { state: 'error' };

/** One Event name's reading from `christmas_tree.events_summary()`. */
export interface EventSummaryRow {
  name: string;
  /** Real (not is_test, not is_bot) Events in the last 7 days. */
  count7d: number;
  /** ISO timestamp of the newest real Event of this name, or null when there is none. */
  lastAt: string | null;
}

export interface TurnedAwayRow {
  /** LA calendar day, YYYY-MM-DD. */
  day: string;
  reason: 'server_busy' | 'too_frequent';
  count: number;
}

export type EventsSummaryReading =
  | { state: 'ok'; byName: EventSummaryRow[]; turnedAway: TurnedAwayRow[]; eventsBytes: number }
  /** The summary function does not exist yet: the migration is not applied. */
  | { state: 'missing' }
  | { state: 'error' };

export interface DashboardSnapshot {
  wishlist: WishlistRow[];
  users: UserRow[];
  trees: TreeRow[];
  photos: PhotoRow[];
  /** Every photo row on the site, imported trees included: what the 1500 limit counts. */
  sitePhotoCount: number;
  sizes: SizesReading;
  eventsSummary: EventsSummaryReading;
}

export type LoadResult =
  | { state: 'ok'; snapshot: DashboardSnapshot }
  /** SUPABASE_SECRET_KEY (or the project URL) is not set on the server. */
  | { state: 'no-secret-key' }
  | { state: 'error' };

// ---------------------------------------------------------------- view

/** Global time window. Applies to flow numbers only. */
export type WindowKey = 'today' | '7d' | 'launch';

/** none = fine (no colour); warn = yellow; alert = red. Always shown with an icon and a word. */
export type Status = 'none' | 'warn' | 'alert';

export interface AttentionItem {
  metric: MetricKey;
  status: Exclude<Status, 'none'>;
  /** 关注项: plain label of what is flagged, e.g. "照片（全站）". */
  label: string;
  /** 读数: the reading, e.g. "1 230 / 1 500（82%）". */
  reading: string;
  /** 发生了什么: one sentence. */
  what: string;
}

export interface WishlistDisplayRow {
  firstName: string;
  lastName: string;
  email: string;
  countryCode: string | null;
  /** English name from the countries list, or "Unknown". */
  countryName: string;
  joinedAt: string;
}

export interface CountryRow {
  /** null = Unknown. */
  code: string | null;
  name: string;
  count: number;
  /** 0..1 of the total. */
  share: number;
  /** Joined in the last 7 LA days including today. */
  new7d: number;
  /** True for US: highlighted and flagged. */
  flagged: boolean;
}

export interface DayCount {
  /** LA calendar day, YYYY-MM-DD. */
  day: string;
  count: number;
}

export type CapacityKey = 'sitePhotos' | 'wishlistRows' | 'fileStorage' | 'database';

export interface CapacityItem {
  key: CapacityKey;
  label: string;
  /** null when it cannot be read (sizes missing or failed). */
  used: number | null;
  limit: number;
  unit: 'count' | 'bytes';
  /** used / limit, or null when unreadable. */
  ratio: number | null;
  status: Status;
  /** Set when used is null: "迁移未应用" or "读取失败". */
  unreadableReason?: string;
  /** Database row only: how much of it is the Events table (null when the Events summary cannot be read). */
  eventsBytes?: number | null;
}

/** The "记录接入" screen's row for one Event name: catalog text plus live counts. */
export interface EventStatusRow {
  key: EventKey;
  label: string;
  side: string;
  /** Real Events in the last 7 days. */
  count7d: number;
  /** ISO timestamp, or null when none arrived yet. */
  lastAt: string | null;
  /** count7d > 0. */
  arriving: boolean;
}

export interface EventsView {
  /** All 19 Event names, in the catalog's order. */
  perName: EventStatusRow[];
  /** Last 30 LA days, oldest first. */
  turnedAway: TurnedAwayRow[];
  /** The Events table's size; null when the summary function is missing or failed to read. */
  eventsBytes: number | null;
  /** Set when eventsBytes is null: "迁移未应用" or "读取失败". */
  unreadableReason?: string;
}

export interface FunnelCohort {
  /** Sign-up LA day. */
  day: string;
  signedUp: number;
  madeFirstTree: number;
  addedFirstPhoto: number;
  /** Younger than 7 days: not final. */
  inProgress: boolean;
}

export interface DashboardView {
  window: WindowKey;
  /** ISO timestamp of `now`. */
  generatedAt: string;
  /** Today's LA day. */
  today: string;
  /** '2026-12-06'. */
  launchDay: string;

  /** Status of every metric that has one; a missing key means 'none'. */
  statuses: Partial<Record<MetricKey, Status>>;
  /** Red first, then yellow. */
  attention: AttentionItem[];

  wishlist: {
    /** Newest first. */
    rows: WishlistDisplayRow[];
    total: number;
    /** By count, descending; the total row is `total`. */
    byCountry: CountryRow[];
    usCount: number;
    /** Joins inside the window. */
    joinsInWindow: number;
    /** The 365 LA days ending today, oldest first. */
    daily: DayCount[];
  };

  health: {
    emptyTrees: {
      /** Trees created at least 24 h ago and not deleted. */
      eligible: number;
      /** Of those, with no photo. */
      empty: number;
      /** empty / eligible, or null when eligible is 0. */
      rate: number | null;
    };
    capacity: CapacityItem[];
    /** Supabase usage page for download traffic, or null if the project ref is unknown. */
    egressUrl: string | null;
    ceilings: {
      treesAtPhotoLimit: number;
      ownersAtTreeLimit: number;
      medianPhotosPerTree: number | null;
    };
  };

  funnel: {
    /** Cohorts whose sign-up day is inside the window, oldest first. */
    cohorts: FunnelCohort[];
    totals: { signedUp: number; madeFirstTree: number; addedFirstPhoto: number };
    /** Median hours from sign-up to first tree, over users who made one within 7 days. */
    medianHoursToFirstTree: number | null;
    /** Median hours from that tree's creation to its first photo. */
    medianHoursToFirstPhoto: number | null;
  };

  /** Not affected by the window: always the last 7 (by_name) and 30 (turned_away) days. */
  events: EventsView;
}
