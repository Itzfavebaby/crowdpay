import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { api } from '../services/api';
import CampaignCard from '../components/CampaignCard';
import CampaignCardSkeleton from '../components/skeletons/CampaignCardSkeleton';
import { useAuth } from '../context/AuthContext';
import {
  CategoryFollowToggle,
  FOLLOWABLE_CATEGORIES,
  useCategoryFollows,
} from '../components/CategoryFollows';
import OnboardingCallout from '../components/OnboardingCallout';
import {
  isContributorOnboardingVisible,
  dismissContributorOnboarding,
  consumeJustRegistered,
} from '../lib/onboarding';
import { getRecentlyViewedIds } from '../lib/recentlyViewed';

const STATUS_OPTIONS = ['', 'active', 'funded', 'closed', 'failed'];
const ASSET_OPTIONS = ['', 'USDC', 'XLM'];
const SORT_OPTIONS = [
  { value: 'newest', key: 'home.newest', labelKey: 'home.newest' },
  { value: 'trending', labelKey: 'home.sortTrending' },
  { value: 'most_funded', key: 'home.mostFunded', labelKey: 'home.mostFunded' },
  { value: 'closest_to_goal', key: 'home.closestToGoal', labelKey: 'home.closestToGoal' },
];
const QUICK_SORT_OPTIONS = [
  { value: 'newest', labelKey: 'home.newest' },
  { value: 'trending', labelKey: 'home.sortTrending' },
  { value: 'funded', labelKey: 'home.sortMostFunded' },
];
const SEARCH_DEBOUNCE_MS = 450;

function mergeUniqueCampaigns(existing, incoming) {
  const seen = new Set();
  const merged = [];
  for (const item of existing) {
    const key = item?.id;
    if (key !== undefined && key !== null) {
      if (seen.has(key)) continue;
      seen.add(key);
    }
    merged.push(item);
  }
  for (const item of incoming) {
    const key = item?.id;
    if (key !== undefined && key !== null) {
      if (seen.has(key)) continue;
      seen.add(key);
    }
    merged.push(item);
  }
  return merged;
}

export default function Home() {
  const { t } = useTranslation();
  const [page, setPage] = useState(0);
  const [campaigns, setCampaigns] = useState([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(true);
  const paginationRequestRef = useRef(false);
  const filterRequestIdRef = useRef(0);
  const [listError, setListError] = useState('');
  const { user } = useAuth();
  const [showContributorTips, setShowContributorTips] = useState(isContributorOnboardingVisible);
  const [welcomeNewUser, setWelcomeNewUser] = useState(false);
  const [searchParams, setSearchParams] = useSearchParams();
  const [searchInput, setSearchInput] = useState(() => searchParams.get('search') || '');
  const [sort, setSort] = useState(() => searchParams.get('sort') || 'newest');
  const [categoryCounts, setCategoryCounts] = useState([]);
  const [facets, setFacets] = useState(null);
  const [featured, setFeatured] = useState([]);
  const [recentlyViewed, setRecentlyViewed] = useState([]);
  const [recommended, setRecommended] = useState([]);
  const [requestVersion, setRequestVersion] = useState(0);
  const {
    followed: followedCategories,
    pending: followPending,
    toggle: toggleCategoryFollow,
  } = useCategoryFollows();

  const search = searchParams.get('search') || '';
  const status = searchParams.get('status') || '';
  const asset = searchParams.get('asset') || '';
  const category = searchParams.get('category') || '';
  const minProgress = searchParams.get('min_progress') || '';
  const minFunding = searchParams.get('min_funding') || '';
  const maxFunding = searchParams.get('max_funding') || '';
  const deadlineWithin = searchParams.get('deadline_within') || '';
  const creatorVerified = searchParams.get('creator_verified') || '';
  const country = searchParams.get('country') || '';

  const limit = Number(searchParams.get('limit') || 20);
  const offset = Number(searchParams.get('offset') || 0);
  // Identity of the active list query. Updated during render so a "Load more"
  // response started under older filters is recognised as stale immediately,
  // before the filter effect has had a chance to bump filterRequestIdRef.
  const queryKey = JSON.stringify([
    search,
    status,
    asset,
    category,
    minProgress,
    minFunding,
    maxFunding,
    deadlineWithin,
    creatorVerified,
    country,
    sort,
    requestVersion,
  ]);
  const queryKeyRef = useRef(queryKey);
  queryKeyRef.current = queryKey;

  useEffect(() => {
    const urlSort = searchParams.get('sort') || 'newest';
    if (urlSort !== sort) {
      setSort(urlSort);
    }
  }, [searchParams]);

  const handleSortChange = (newSort) => {
    setSort(newSort);
    setFilters({ sort: newSort });
  };

  const hasActiveFilters =
    Boolean(search.trim()) ||
    Boolean(asset) ||
    Boolean(status) ||
    Boolean(category) ||
    Boolean(minFunding) ||
    Boolean(maxFunding) ||
    Boolean(deadlineWithin) ||
    Boolean(creatorVerified) ||
    Boolean(country) ||
    sort !== 'newest';

  useEffect(() => {
    if (consumeJustRegistered()) {
      setWelcomeNewUser(true);
    }
    api
      .getCampaignCategories()
      .then(setCategoryCounts)
      .catch(() => {});
    api
      .getCampaignFacets()
      .then(setFacets)
      .catch(() => {});
    api
      .getFeaturedCampaigns()
      .then(setFeatured)
      .catch(() => {});

    const viewedIds = getRecentlyViewedIds(6);
    if (viewedIds.length === 0) return;
    Promise.all(viewedIds.map((id) => api.getCampaign(id).catch(() => null))).then((results) => {
      const viewedCampaigns = results.filter(Boolean);
      setRecentlyViewed(viewedCampaigns);

      if (user) {
        api
          .getRecommendedCampaigns({ limit: 6 })
          .then((data) => {
            const viewedIdSet = new Set(viewedIds);
            setRecommended(
              (Array.isArray(data) ? data : []).filter((c) => !viewedIdSet.has(c.id)).slice(0, 6)
            );
          })
          .catch(() => {});
        return;
      }

      const categoryTally = {};
      viewedCampaigns.forEach((c) => {
        if (!c.category) return;
        categoryTally[c.category] = (categoryTally[c.category] || 0) + 1;
      });
      const topCategory = Object.entries(categoryTally).sort((a, b) => b[1] - a[1])[0]?.[0];
      if (!topCategory) return;

      api
        .getCampaigns({ category: topCategory, sort: 'trending', limit: 8 })
        .then((data) => {
          const viewedIdSet = new Set(viewedIds);
          setRecommended((data.campaigns || []).filter((c) => !viewedIdSet.has(c.id)).slice(0, 6));
        })
        .catch(() => {});
    });
  }, [user]);

  useEffect(() => {
    setSearchInput(search);
  }, [search]);

  useEffect(() => {
    const timer = setTimeout(() => {
      if (searchInput.trim() === search.trim()) return;
      setFilters({ search: searchInput.trim() });
    }, SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [searchInput, search]);

  useEffect(() => {
    const requestId = ++filterRequestIdRef.current;
    let cancelled = false;
    paginationRequestRef.current = false;
    setLoadingMore(false);
    setListError('');
    setLoading(true);
    api
      .getCampaigns({
        search,
        status,
        asset,
        category,
        min_progress: minProgress,
        min_funding: minFunding,
        max_funding: maxFunding,
        deadline_within: deadlineWithin,
        creator_verified: creatorVerified,
        country,
        sort,
        limit,
        offset,
      })
      .then((data) => {
        if (cancelled || requestId !== filterRequestIdRef.current) return;
        const nextCampaigns = mergeUniqueCampaigns([], data.campaigns || []);
        const nextTotal = data.total || 0;
        setCampaigns(nextCampaigns);
        setTotal(nextTotal);
        setHasMore(nextCampaigns.length < nextTotal);
        setPage(1);
      })
      .catch(() => {
        if (cancelled || requestId !== filterRequestIdRef.current) return;
        setListError(t('home.loadError'));
      })
      .finally(() => {
        if (cancelled || requestId !== filterRequestIdRef.current) return;
        setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [
    search,
    status,
    asset,
    category,
    minProgress,
    minFunding,
    maxFunding,
    deadlineWithin,
    creatorVerified,
    country,
    sort,
    requestVersion,
  ]);

  async function loadMore() {
    if (loadingMore || !hasMore || paginationRequestRef.current) return;

    const activeFilterRequestId = filterRequestIdRef.current;
    const activeQueryKey = queryKey;
    const isStale = () =>
      activeFilterRequestId !== filterRequestIdRef.current ||
      activeQueryKey !== queryKeyRef.current;
    paginationRequestRef.current = true;
    const scrollPosition = window.scrollY;
    setLoadingMore(true);
    setListError('');

    try {
      const { campaigns: next, total: nextTotal } = await api.getCampaigns({
        search,
        status,
        asset,
        category,
        min_progress: minProgress,
        min_funding: minFunding,
        max_funding: maxFunding,
        deadline_within: deadlineWithin,
        creator_verified: creatorVerified,
        country,
        sort,
        limit: 20,
        offset: page * 20,
      });

      if (isStale()) return;

      const incoming = next || [];
      const updated = mergeUniqueCampaigns(campaigns, incoming);
      setCampaigns(updated);
      setHasMore(incoming.length > 0 && updated.length < nextTotal);
      setTotal(nextTotal);
      setPage((p) => p + 1);

      window.requestAnimationFrame(() => {
        window.scrollTo({ top: scrollPosition });
      });
    } catch (err) {
      if (isStale()) return;
      setListError(err.message || t('home.loadingCampaigns'));
    } finally {
      if (!isStale()) {
        paginationRequestRef.current = false;
        setLoadingMore(false);
      }
    }
  }

  const setFilters = (next) => {
    const params = new URLSearchParams(searchParams);
    Object.entries(next).forEach(([key, value]) => {
      if (value === '' || value === null) {
        params.delete(key);
      } else {
        params.set(key, String(value));
      }
    });
    params.delete('offset');
    setSearchParams(params, { replace: true });
  };

  function dismissContributorTips() {
    dismissContributorOnboarding();
    setShowContributorTips(false);
  }

  return (
    <main className="container" style={{ paddingTop: '1.5rem', paddingBottom: '4rem' }}>
      {welcomeNewUser && (
        <div className="alert alert--success" style={{ marginBottom: '1rem' }} role="status">
          <strong>{t('home.welcomeTitle')}</strong> {t('home.welcomeBody')}
          <button
            type="button"
            onClick={() => setWelcomeNewUser(false)}
            style={{
              marginLeft: '0.5rem',
              background: 'transparent',
              color: 'var(--color-success-text)',
              fontWeight: 600,
              textDecoration: 'underline',
              padding: 0,
              minHeight: 'auto',
            }}
          >
            {t('common.dismiss')}
          </button>
        </div>
      )}

      {user && showContributorTips && (
        <OnboardingCallout title={t('home.onboardingTitle')} onDismiss={dismissContributorTips}>
          <ul>
            <li>{t('home.onboardingItem1')}</li>
            <li>{t('home.onboardingItem2')}</li>
            <li>{t('home.onboardingItem3')}</li>
          </ul>
        </OnboardingCallout>
      )}

      <div style={styles.hero}>
        <h1 style={styles.h1}>{t('home.hero_title')}</h1>
        <p style={styles.sub}>{t('home.hero_subtitle')}</p>
        {user ? (
          <div className="hero-actions">
            {(user.role === 'creator' || user.role === 'admin') && (
              <Link
                to="/campaigns/new"
                className="btn-primary"
                style={{
                  fontSize: '1rem',
                  padding: '0.75rem 1.5rem',
                  width: '100%',
                  textAlign: 'center',
                }}
              >
                {t('home.startCampaign')}
              </Link>
            )}
            <span style={styles.muted}>{t('home.browseHint')}</span>
          </div>
        ) : (
          <div className="hero-actions hero-actions--row-sm">
            <Link
              to="/register"
              className="btn-primary"
              style={{
                flex: '1 1 140px',
                minWidth: '140px',
                fontSize: '1rem',
                padding: '0.75rem 1.5rem',
                textAlign: 'center',
              }}
            >
              {t('home.createAccount')}
            </Link>
            <Link
              to="/login"
              className="btn-secondary"
              style={{
                flex: '1 1 140px',
                minWidth: '140px',
                fontSize: '1rem',
                padding: '0.75rem 1.5rem',
                textAlign: 'center',
              }}
            >
              {t('login.title')}
            </Link>
          </div>
        )}
      </div>

      {featured.length > 0 && (
        <section style={{ marginBottom: '2.5rem' }}>
          <h2 style={styles.sectionTitle}>{t('home.featuredCampaigns')}</h2>
          <div
            style={{
              ...styles.grid,
              gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 340px), 1fr))',
            }}
          >
            {featured.map((c) => (
              <CampaignCard key={c.id} campaign={c} featured />
            ))}
          </div>
        </section>
      )}

      {recommended.length > 0 && (
        <section style={{ marginBottom: '2.5rem' }}>
          <h2 style={styles.sectionTitle}>Recommended for you</h2>
          <div
            style={{
              ...styles.grid,
              gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 300px), 1fr))',
            }}
          >
            {recommended.map((c) => (
              <CampaignCard key={c.id} campaign={c} />
            ))}
          </div>
        </section>
      )}

      {recentlyViewed.length > 0 && (
        <section style={{ marginBottom: '2.5rem' }}>
          <h2 style={styles.sectionTitle}>Recently viewed</h2>
          <div
            style={{
              ...styles.grid,
              gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 300px), 1fr))',
            }}
          >
            {recentlyViewed.map((c) => (
              <CampaignCard key={c.id} campaign={c} />
            ))}
          </div>
        </section>
      )}

      <div style={styles.filterBar}>
        <label style={styles.filterItem}>
          {t('home.searchLabel')}
          <input
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder={t('home.searchPlaceholder')}
            style={styles.filterInput}
            aria-label={t('home.searchLabel')}
          />
        </label>
        <label style={styles.filterItem}>
          {t('home.statusLabel')}
          <select
            value={status}
            onChange={(e) => setFilters({ status: e.target.value })}
            style={styles.filterInput}
          >
            {STATUS_OPTIONS.map((option) => (
              <option key={option} value={option}>
                {option === ''
                  ? t('home.anyStatus')
                  : t(`home.status${option[0].toUpperCase()}${option.slice(1)}`)}
              </option>
            ))}
          </select>
        </label>
        <label style={styles.filterItem}>
          {t('home.assetLabel')}
          <select
            value={asset}
            onChange={(e) => setFilters({ asset: e.target.value })}
            style={styles.filterInput}
          >
            {ASSET_OPTIONS.map((option) => (
              <option key={option} value={option}>
                {option === '' ? t('home.anyAsset') : option}
              </option>
            ))}
          </select>
        </label>
        <label style={styles.filterItem}>
          Category
          <input
            value={category}
            onChange={(e) => setFilters({ category: e.target.value })}
            placeholder="e.g. tech, art"
            style={styles.filterInput}
          />
        </label>
        <label style={styles.filterItem}>
          Min Progress (%)
          <input
            type="number"
            min="0"
            max="100"
            value={minProgress}
            onChange={(e) => setFilters({ min_progress: e.target.value })}
            placeholder="e.g. 50"
            style={styles.filterInput}
          />
        </label>
        <label style={styles.filterItem}>
          Min Raised
          <input
            type="number"
            min="0"
            value={minFunding}
            onChange={(e) => setFilters({ min_funding: e.target.value })}
            placeholder={facets ? `${facets.funding?.min ?? 0}` : 'e.g. 100'}
            style={styles.filterInput}
            aria-label="Minimum amount raised"
          />
        </label>
        <label style={styles.filterItem}>
          Max Raised
          <input
            type="number"
            min="0"
            value={maxFunding}
            onChange={(e) => setFilters({ max_funding: e.target.value })}
            placeholder={facets ? `${facets.funding?.max ?? 0}` : 'e.g. 5000'}
            style={styles.filterInput}
            aria-label="Maximum amount raised"
          />
        </label>
        <label style={styles.filterItem}>
          Ending Within
          <select
            value={deadlineWithin}
            onChange={(e) => setFilters({ deadline_within: e.target.value })}
            style={styles.filterInput}
            aria-label="Deadline proximity"
          >
            <option value="">Any time</option>
            <option value="3">3 days</option>
            <option value="7">7 days</option>
            <option value="14">14 days</option>
            <option value="30">30 days</option>
          </select>
        </label>
        {facets?.countries?.length > 0 && (
          <label style={styles.filterItem}>
            Location
            <select
              value={country}
              onChange={(e) => setFilters({ country: e.target.value })}
              style={styles.filterInput}
              aria-label="Geographic location"
            >
              <option value="">Anywhere</option>
              {facets.countries.map((c) => (
                <option key={c.country} value={c.country}>
                  {c.country} ({c.count})
                </option>
              ))}
            </select>
          </label>
        )}
        <label
          style={{
            ...styles.filterItem,
            flexDirection: 'row',
            alignItems: 'center',
            gap: '0.4rem',
          }}
        >
          <input
            type="checkbox"
            checked={creatorVerified === 'true'}
            onChange={(e) => setFilters({ creator_verified: e.target.checked ? 'true' : '' })}
            aria-label="Only verified creators"
          />
          Verified creators only
          {typeof facets?.verified_creators === 'number' && ` (${facets.verified_creators})`}
        </label>
        <label style={styles.filterItem}>
          {t('home.sortLabel')}
          <select
            value={sort}
            onChange={(e) => handleSortChange(e.target.value)}
            style={styles.filterInput}
          >
            {SORT_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.key ? t(option.key) : t(option.labelKey)}
              </option>
            ))}
          </select>
        </label>
      </div>

      {(search ||
        status ||
        asset ||
        category ||
        minProgress ||
        minFunding ||
        maxFunding ||
        deadlineWithin ||
        creatorVerified ||
        country) && (
        <div style={styles.activeFilters}>
          {search && (
            <button
              type="button"
              className="filter-chip"
              onClick={() => setFilters({ search: '' })}
            >
              Search: {search} ✕
            </button>
          )}
          {status && (
            <button
              type="button"
              className="filter-chip"
              onClick={() => setFilters({ status: '' })}
            >
              Status: {status} ✕
            </button>
          )}
          {asset && (
            <button type="button" className="filter-chip" onClick={() => setFilters({ asset: '' })}>
              Asset: {asset} ✕
            </button>
          )}
          {category && (
            <button
              type="button"
              className="filter-chip"
              onClick={() => setFilters({ category: '' })}
            >
              Category: {category} ✕
            </button>
          )}
          {minProgress && (
            <button
              type="button"
              className="filter-chip"
              onClick={() => setFilters({ min_progress: '' })}
            >
              Min Progress: {minProgress}% ✕
            </button>
          )}
          {minFunding && (
            <button
              type="button"
              className="filter-chip"
              onClick={() => setFilters({ min_funding: '' })}
            >
              Min Raised: {minFunding} ✕
            </button>
          )}
          {maxFunding && (
            <button
              type="button"
              className="filter-chip"
              onClick={() => setFilters({ max_funding: '' })}
            >
              Max Raised: {maxFunding} ✕
            </button>
          )}
          {deadlineWithin && (
            <button
              type="button"
              className="filter-chip"
              onClick={() => setFilters({ deadline_within: '' })}
            >
              Ending within: {deadlineWithin}d ✕
            </button>
          )}
          {creatorVerified === 'true' && (
            <button
              type="button"
              className="filter-chip"
              onClick={() => setFilters({ creator_verified: '' })}
            >
              Verified creators ✕
            </button>
          )}
          {country && (
            <button
              type="button"
              className="filter-chip"
              onClick={() => setFilters({ country: '' })}
            >
              Location: {country} ✕
            </button>
          )}
        </div>
      )}

      <h2 style={styles.sectionTitle}>{t('home.activeCampaigns')}</h2>
      {user && (
        <p
          style={{ color: 'var(--color-text-hint)', fontSize: '0.85rem', marginBottom: '0.75rem' }}
        >
          Follow a category to receive new campaigns in your weekly digest.
        </p>
      )}
      <div style={styles.sortBar}>
        <button
          type="button"
          className={category === '' ? 'pill-active' : 'pill'}
          onClick={() => setFilters({ category: '' })}
        >
          {t('home.allCategories')}
        </button>
        {categoryCounts.map((cat) => (
          <span
            key={cat.category}
            style={{ display: 'inline-flex', gap: '0.3rem', alignItems: 'center' }}
          >
            <button
              type="button"
              className={category === cat.category ? 'pill-active' : 'pill'}
              onClick={() => setFilters({ category: cat.category })}
            >
              {t(`home.categories.${cat.category}`, { defaultValue: cat.category })} ({cat.count})
            </button>
            {user && FOLLOWABLE_CATEGORIES.includes(cat.category) && (
              <CategoryFollowToggle
                category={cat.category}
                following={followedCategories.has(cat.category)}
                disabled={followPending.has(cat.category)}
                onToggle={toggleCategoryFollow}
              />
            )}
          </span>
        ))}
      </div>

      <div style={styles.sortBar}>
        {QUICK_SORT_OPTIONS.map((opt) => (
          <button
            key={opt.value}
            type="button"
            className={sort === opt.value ? 'pill-active' : 'pill'}
            onClick={() => handleSortChange(opt.value)}
          >
            {t(opt.labelKey)}
          </button>
        ))}
      </div>

      {loading ? (
        <div style={styles.grid}>
          {Array.from({ length: 6 }, (_, i) => (
            <CampaignCardSkeleton key={i} />
          ))}
        </div>
      ) : listError ? (
        <div className="load-state load-state--error" role="alert">
          <span className="load-state__icon" aria-hidden="true">
            !
          </span>
          <div>
            <strong>{t('home.loadErrorTitle')}</strong>
            <p>{listError}</p>
          </div>
          <button
            type="button"
            className="btn-secondary"
            onClick={() => setRequestVersion((value) => value + 1)}
          >
            {t('home.tryAgain')}
          </button>
        </div>
      ) : campaigns.length === 0 ? (
        <div className="alert alert--info">
          {hasActiveFilters ? (
            <>
              {t('home.noMatches')}{' '}
              <button
                type="button"
                onClick={() => {
                  setSearchInput('');
                  setSearchParams({}, { replace: true });
                }}
                style={{
                  background: 'transparent',
                  color: 'var(--color-info-text)',
                  fontWeight: 700,
                  textDecoration: 'underline',
                  padding: 0,
                  minHeight: 'auto',
                }}
              >
                {t('common.clearFilters')}
              </button>
            </>
          ) : user && (user.role === 'creator' || user.role === 'admin') ? (
            <>
              {t('home.noCampaigns')}{' '}
              <Link
                to="/campaigns/new"
                style={{ color: 'var(--color-info-text)', fontWeight: 700 }}
              >
                {t('home.startCampaign')}
              </Link>
              .
            </>
          ) : (
            <>{t('home.noPublicCampaigns')}</>
          )}
        </div>
      ) : (
        <>
          <div style={styles.grid}>
            {campaigns.map((c) => (
              <CampaignCard key={c.id} campaign={c} />
            ))}
          </div>
          {loadingMore && (
            <div
              aria-busy="true"
              aria-live="polite"
              style={{ ...styles.grid, marginTop: '1.25rem' }}
            >
              {Array.from({ length: 4 }, (_, i) => (
                <CampaignCardSkeleton key={`pagination-skeleton-${i}`} />
              ))}
            </div>
          )}
          <div style={styles.pagination}>
            <span style={styles.paginationInfo}>
              {t('home.showingCampaigns', { count: campaigns.length, total })}
            </span>
            {hasMore && (
              <div style={styles.loadMoreContainer}>
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={loadMore}
                  disabled={loadingMore}
                  style={styles.loadMoreButton}
                >
                  {loadingMore ? t('home.loadingMore') : t('home.loadMore')}
                </button>
              </div>
            )}
          </div>
        </>
      )}
    </main>
  );
}

const styles = {
  hero: { textAlign: 'center', padding: '2rem 0 2.5rem' },
  h1: {
    fontSize: 'clamp(1.85rem, 5vw, 2.85rem)',
    fontWeight: 800,
    marginBottom: '1rem',
    color: 'var(--color-text-primary)',
  },
  sub: {
    fontSize: 'clamp(0.95rem, 2.5vw, 1.1rem)',
    color: 'var(--color-text-secondary)',
    marginBottom: '1.5rem',
    maxWidth: '560px',
    margin: '0 auto 1.5rem',
    lineHeight: 1.55,
  },
  muted: {
    fontSize: '0.85rem',
    color: 'var(--color-text-hint)',
    maxWidth: '320px',
    lineHeight: 1.4,
    textAlign: 'center',
  },
  sectionTitle: {
    fontSize: '1.2rem',
    fontWeight: 700,
    marginBottom: '1.1rem',
    color: 'var(--color-text-primary)',
  },
  sortBar: {
    display: 'flex',
    gap: '0.5rem',
    marginBottom: '1.25rem',
    flexWrap: 'wrap',
  },
  filterBar: {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
    gap: '1rem',
    marginBottom: '1.25rem',
  },
  filterItem: {
    display: 'flex',
    flexDirection: 'column',
    gap: '0.35rem',
    fontSize: '0.9rem',
    color: 'var(--color-text-primary)',
  },
  filterInput: {
    width: '100%',
    padding: '0.75rem',
    borderRadius: '8px',
    border: '1px solid var(--color-border)',
    fontSize: '0.95rem',
  },
  grid: {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 300px), 1fr))',
    gap: '1.25rem',
  },
  pagination: {
    marginTop: '1.25rem',
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    gap: '1rem',
  },
  paginationInfo: { color: 'var(--color-text-secondary)', fontSize: '0.95rem' },
  loadMoreContainer: { display: 'flex', justifyContent: 'center', width: '100%' },
  loadMoreButton: {
    padding: '0.75rem 2rem',
    fontSize: '1.05rem',
    cursor: 'pointer',
    borderRadius: '8px',
    border: '1px solid var(--color-border)',
  },
};
