import React, { useEffect, useState, useCallback } from 'react';
import { Link, Navigate, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../context/AuthContext';
import { api } from '../services/api';
import KycPrompt from '../components/KycPrompt';
import VerificationBadge from '../components/VerificationBadge';
import CampaignStatusBadge from '../components/CampaignStatusBadge';
import ContributorDashboard from '../components/ContributorDashboard';
import SubscriptionsPanel from '../components/SubscriptionsPanel';
import FollowedCampaigns from '../components/FollowedCampaigns';
import DepositModal from '../components/DepositModal';
import ApiKeysPanel from '../components/ApiKeysPanel';
import { stellarExpertTxUrl, stellarExpertAccountUrl } from '../config/stellar';
import ThankYouModal from '../components/ThankYouModal';
import CreatorOnboardingChecklist from '../components/CreatorOnboardingChecklist';

const BackerInsightsCard = React.lazy(() => import('../components/BackerInsightsCard'));
const MiniLineChart = React.lazy(() => import('../components/MiniLineChart'));

const TABS = [
  { id: 'campaigns', labelKey: 'dashboard.tabs.campaigns' },
  { id: 'contributions', labelKey: 'dashboard.tabs.contributions' },
  { id: 'subscriptions', labelKey: 'dashboard.tabs.subscriptions' },
  { id: 'following', labelKey: 'dashboard.tabs.following' },
  { id: 'analytics', labelKey: 'dashboard.tabs.analytics' },
  { id: 'api-keys', labelKey: 'dashboard.tabs.apiKeys' },
];

function progressPct(campaign) {
  if (!Number(campaign.target_amount)) return 0;
  return Math.min(100, (Number(campaign.raised_amount) / Number(campaign.target_amount)) * 100);
}

function exportCSV(rows, filename) {
  if (!rows.length) return;
  const keys = Object.keys(rows[0]);
  const csv = [
    keys.join(','),
    ...rows.map((r) => keys.map((k) => JSON.stringify(r[k] ?? '')).join(',')),
  ].join('\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
  a.download = filename;
  a.click();
}

function daysUntil(dateStr) {
  if (!dateStr) return null;
  return Math.ceil((new Date(dateStr) - new Date()) / (1000 * 60 * 60 * 24));
}

function daysSince(dateStr) {
  if (!dateStr) return null;
  return Math.floor((new Date() - new Date(dateStr)) / (1000 * 60 * 60 * 24));
}

function buildActionItems(campaigns, milestonesByCampaign, lastUpdateByCampaign) {
  const items = [];

  campaigns.forEach((campaign) => {
    if (campaign.status === 'draft') {
      items.push({
        key: `draft-${campaign.id}`,
        priority: 2,
        campaignId: campaign.id,
        title: `"${campaign.title}" is still a draft`,
        detail: 'Publish it so backers can find and support it.',
      });
      return;
    }

    if (campaign.status !== 'active') return;

    const approvedMilestones = (milestonesByCampaign[campaign.id] || []).filter(
      (m) => m.status === 'approved'
    );
    if (approvedMilestones.length > 0) {
      items.push({
        key: `withdraw-${campaign.id}`,
        priority: 0,
        campaignId: campaign.id,
        title: `Funds ready to withdraw for "${campaign.title}"`,
        detail: `${approvedMilestones.length} approved milestone${approvedMilestones.length > 1 ? 's' : ''} awaiting release.`,
      });
    }

    const lastUpdate = lastUpdateByCampaign[campaign.id];
    const campaignAgeDays = daysSince(campaign.created_at) ?? 0;
    const sinceUpdateDays = lastUpdate ? daysSince(lastUpdate.created_at) : campaignAgeDays;
    if (campaignAgeDays >= 7 && (sinceUpdateDays === null || sinceUpdateDays >= 10)) {
      items.push({
        key: `update-${campaign.id}`,
        priority: 1,
        campaignId: campaign.id,
        title: `"${campaign.title}" needs an update`,
        detail: lastUpdate
          ? `Last update was ${sinceUpdateDays} days ago. Backers stay engaged when they hear from you.`
          : 'No updates posted yet. Share your progress with backers.',
      });
    }

    const pct = progressPct(campaign);
    const deadlineDays = daysUntil(campaign.deadline);
    if (deadlineDays !== null && deadlineDays >= 0 && deadlineDays <= 7 && pct < 75) {
      items.push({
        key: `deadline-${campaign.id}`,
        priority: 1,
        campaignId: campaign.id,
        title: `"${campaign.title}" is running out of time`,
        detail: `${deadlineDays} day${deadlineDays === 1 ? '' : 's'} left at ${pct.toFixed(0)}% funded. Consider sharing it again.`,
      });
    }

    if (campaign.is_hidden) {
      items.push({
        key: `hidden-${campaign.id}`,
        priority: 2,
        campaignId: campaign.id,
        title: `"${campaign.title}" is hidden from discovery`,
        detail: 'Make it visible again if you want new backers to find it.',
      });
    }
  });

  return items.sort((a, b) => a.priority - b.priority);
}

function ActionCenter({ campaigns }) {
  const [milestonesByCampaign, setMilestonesByCampaign] = useState({});
  const [lastUpdateByCampaign, setLastUpdateByCampaign] = useState({});
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    const activeCampaigns = campaigns.filter((c) => c.status === 'active');
    if (activeCampaigns.length === 0) {
      setLoaded(true);
      return;
    }
    let cancelled = false;
    Promise.all(
      activeCampaigns.map((c) =>
        Promise.all([
          api.getMilestones(c.id).catch(() => []),
          api.getCampaignUpdates(c.id, { limit: 1 }).catch(() => null),
        ]).then(([milestones, updatesRes]) => [c.id, milestones, updatesRes])
      )
    ).then((results) => {
      if (cancelled) return;
      const milestoneMap = {};
      const updateMap = {};
      results.forEach(([id, milestones, updatesRes]) => {
        milestoneMap[id] = milestones || [];
        const updates = Array.isArray(updatesRes) ? updatesRes : updatesRes?.updates;
        if (updates && updates.length > 0) updateMap[id] = updates[0];
      });
      setMilestonesByCampaign(milestoneMap);
      setLastUpdateByCampaign(updateMap);
      setLoaded(true);
    });
    return () => {
      cancelled = true;
    };
  }, [campaigns]);

  if (!loaded) return null;

  const items = buildActionItems(campaigns, milestonesByCampaign, lastUpdateByCampaign);
  if (items.length === 0) return null;

  return (
    <div className="campaign-card" style={{ marginBottom: '1rem', minHeight: 'auto' }}>
      <strong style={{ fontSize: '1rem' }}>What needs your attention</strong>
      <div style={{ display: 'grid', gap: '0.6rem', marginTop: '0.75rem' }}>
        {items.map((item) => (
          <Link
            key={item.key}
            to={`/campaigns/${item.campaignId}`}
            style={{
              display: 'block',
              padding: '0.65rem 0.85rem',
              borderRadius: '8px',
              border: '1px solid var(--color-border-lighter)',
              textDecoration: 'none',
              color: 'inherit',
            }}
          >
            <div style={{ fontWeight: 700, fontSize: '0.9rem' }}>{item.title}</div>
            <div
              style={{
                fontSize: '0.82rem',
                color: 'var(--color-text-secondary)',
                marginTop: '0.15rem',
              }}
            >
              {item.detail}
            </div>
          </Link>
        ))}
      </div>
    </div>
  );
}

function MilestoneFunnel({ campaignId }) {
  const { t } = useTranslation();
  const [milestones, setMilestones] = useState(null);
  const [campaign, setCampaign] = useState(null);

  useEffect(() => {
    Promise.all([api.getMilestones(campaignId), api.getCampaign(campaignId)])
      .then(([ms, c]) => {
        setMilestones(ms);
        setCampaign(c);
      })
      .catch(() => {});
  }, [campaignId]);

  if (!milestones || milestones.length === 0) return null;

  const raised = Number(campaign?.raised_amount || 0);
  const target = Number(campaign?.target_amount || 1);

  return (
    <div style={{ marginTop: '0.75rem' }}>
      <strong style={{ fontSize: '0.9rem' }}>{t('dashboard.milestoneFunnel')}</strong>
      {milestones.map((m) => {
        const threshold = (Number(m.release_percentage) / 100) * target;
        const pct = Math.min(100, (raised / threshold) * 100);
        return (
          <div key={m.id} style={{ marginTop: '0.5rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.82rem' }}>
              <span>{m.title}</span>
              <span style={{ color: 'var(--color-text-hint)' }}>
                {m.release_percentage}% ·{' '}
                {t('dashboard.percentFunded', { percent: pct.toFixed(0) })}
              </span>
            </div>
            <div
              style={{
                background: 'var(--color-surface)',
                borderRadius: 99,
                height: 6,
                marginTop: 3,
              }}
            >
              <div
                style={{
                  width: `${pct}%`,
                  height: 6,
                  borderRadius: 99,
                  background: m.status === 'released' ? '#22c55e' : 'var(--color-accent)',
                }}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
}

export default function Dashboard() {
  const { user, ready, updateUser } = useAuth();
  const { t } = useTranslation();
  const [searchParams, setSearchParams] = useSearchParams();
  const tabParam = searchParams.get('tab');
  const activeTab =
    tabParam === 'contributions'
      ? 'contributions'
      : tabParam === 'subscriptions'
        ? 'subscriptions'
        : tabParam === 'following'
          ? 'following'
          : tabParam === 'referrals'
            ? 'referrals'
            : tabParam === 'analytics'
              ? 'analytics'
              : tabParam === 'api-keys'
                ? 'api-keys'
                : 'campaigns';

  const [stats, setStats] = useState(null);
  const [campaigns, setCampaigns] = useState([]);
  const [loadingCampaigns, setLoadingCampaigns] = useState(true);
  const [campaignsPage, setCampaignsPage] = useState(1);
  const [campaignsTotalPages, setCampaignsTotalPages] = useState(1);
  const [campaignsTotal, setCampaignsTotal] = useState(0);
  const [isCampaignsPageLoading, setIsCampaignsPageLoading] = useState(false);
  const [loadingContributions, setLoadingContributions] = useState(false);
  const [error, setError] = useState('');
  const [balance, setBalance] = useState(null);
  const [balanceLoading, setBalanceLoading] = useState(true);
  const [showDepositModal, setShowDepositModal] = useState(false);
  const [dashAnalytics, setDashAnalytics] = useState(null);
  const [analyticsLoading, setAnalyticsLoading] = useState(false);
  const [selectedCampaignId, setSelectedCampaignId] = useState(null);
  const [campaignAnalytics, setCampaignAnalytics] = useState(null);
  const [campaignContributors, setCampaignContributors] = useState(null);
  const [campaignBackers, setCampaignBackers] = useState(null);
  const [referralData, setReferralData] = useState({});
  const [referralLoading, setReferralLoading] = useState(false);
  const [exportingCampaignId, setExportingCampaignId] = useState(null);
  const [bulkThankYouCampaignId, setBulkThankYouCampaignId] = useState(null);
  const [individualThankYouContribution, setIndividualThankYouContribution] = useState(null);
  const [campaignContributions, setCampaignContributions] = useState([]);
  const [contributionsLoading, setContributionsLoading] = useState(false);
  const [thankYouSent, setThankYouSent] = useState('');
  const [togglingVisibility, setTogglingVisibility] = useState(null);

  const isCreator = user?.role === 'creator' || user?.role === 'admin';

  const visibleTabs = isCreator
    ? [...TABS, { id: 'referrals', labelKey: 'dashboard.tabs.referrals' }]
    : TABS.filter((t) => t.id !== 'analytics');

  const kycRequired =
    user?.kyc_required_for_campaigns ??
    String(import.meta.env.VITE_KYC_REQUIRED_FOR_CAMPAIGNS ?? 'true').toLowerCase() !== 'false';

  useEffect(() => {
    if (!user) return;
    setLoadingCampaigns(true);
    setLoadingContributions(true);
    setError('');

    api
      .getMyBalance()
      .then((d) => setBalance(d.balance))
      .catch(() => {})
      .finally(() => setBalanceLoading(false));

    if (isCreator) {
      Promise.all([api.getMe(), api.getMyStats()])
        .then(([me, s]) => {
          updateUser(me);
          setStats(s);
          // pre-fetch dashboard analytics for the analytics tab
          api
            .getUserDashboardAnalytics()
            .then(setDashAnalytics)
            .catch(() => {});
        })
        .catch((err) => setError(err.message || 'Could not load dashboard'))
        .finally(() => {
          setLoadingCampaigns(false);
          setLoadingContributions(false);
        });
    } else {
      setLoadingCampaigns(false);
      setLoadingContributions(false);
    }
  }, [isCreator, user, updateUser]);

  useEffect(() => {
    if (!user || !isCreator) return;
    setIsCampaignsPageLoading(true);
    api
      .getMyCampaigns({ page: campaignsPage, limit: 20 })
      .then((res) => {
        if (res.data && res.pagination) {
          setCampaigns(res.data);
          setCampaignsTotalPages(res.pagination.totalPages);
          setCampaignsTotal(res.pagination.total);
        } else {
          setCampaigns(res);
          setCampaignsTotalPages(1);
          setCampaignsTotal(res.length || 0);
        }
      })
      .catch((err) => setError(err.message || 'Could not load campaigns'))
      .finally(() => {
        setLoadingCampaigns(false);
        setIsCampaignsPageLoading(false);
      });
  }, [isCreator, user, campaignsPage]);

  const loadCampaignAnalytics = useCallback((id) => {
    setSelectedCampaignId(id);
    setCampaignAnalytics(null);
    setCampaignContributors(null);
    setCampaignContributions([]);
    setAnalyticsLoading(true);
    setContributionsLoading(true);
    Promise.all([
      api.getCampaignAnalytics(id),
      api.getCampaignAnalyticsContributors(id),
      api.getContributions(id, { limit: 100 }),
    ])
      .then(([a, c, ctr]) => {
        setCampaignAnalytics(a);
        setCampaignContributors(c);
        setCampaignContributions(ctr.contributions || []);
      })
      .catch(() => {})
      .finally(() => {
        setAnalyticsLoading(false);
        setContributionsLoading(false);
      });
  }, []);

  const handleExportContributions = useCallback(async (campaign) => {
    setError('');
    setExportingCampaignId(campaign.id);
    try {
      const { blob, filename } = await api.exportCampaignContributions(campaign.id);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err.message || 'Could not export campaign contributors');
    } finally {
      setExportingCampaignId(null);
    }
  }, []);

  const handleToggleVisibility = useCallback(async (campaign) => {
    setError('');
    setTogglingVisibility(campaign.id);
    try {
      const newHidden = !campaign.is_hidden;
      await api.toggleCampaignVisibility(campaign.id, newHidden);
      setCampaigns((prev) =>
        prev.map((c) => (c.id === campaign.id ? { ...c, is_hidden: newHidden } : c))
      );
    } catch (err) {
      setError(err.message || 'Could not change campaign visibility');
    } finally {
      setTogglingVisibility(null);
    }
  }, []);

  useEffect(() => {
    if (!isCreator || activeTab !== 'referrals' || !campaigns.length) return;
    setReferralLoading(true);
    Promise.all(
      campaigns.map((c) =>
        api
          .getReferralLeaderboard(c.id)
          .then((rows) => [c.id, rows])
          .catch(() => [c.id, []])
      )
    )
      .then((results) => {
        const data = {};
        results.forEach(([id, rows]) => {
          data[id] = rows;
        });
        setReferralData(data);
      })
      .catch(() => {})
      .finally(() => setReferralLoading(false));
  }, [isCreator, activeTab, campaigns]);

  useEffect(() => {
    const kycParam = searchParams.get('kyc');
    if (!user || (kycParam !== 'returned' && kycParam !== 'started')) return undefined;

    let cancelled = false;
    let attempts = 0;
    const maxAttempts = 40;

    async function pollKycStatus() {
      while (!cancelled && attempts < maxAttempts) {
        attempts += 1;
        try {
          const status = await api.getKycStatus();
          if (status.status === 'verified' || status.status === 'rejected') {
            const me = await api.getMe();
            updateUser(me);
            setSearchParams(
              (params) => {
                params.delete('kyc');
                params.delete('reference');
                return params;
              },
              { replace: true }
            );
            break;
          }
        } catch {
          // keep polling until Persona webhook lands
        }
        await new Promise((resolve) => setTimeout(resolve, 3000));
      }
    }

    pollKycStatus();
    return () => {
      cancelled = true;
    };
  }, [user, searchParams, updateUser, setSearchParams]);

  function setTab(tabId) {
    if (tabId === 'contributions') {
      setSearchParams({ tab: 'contributions' });
    } else if (tabId === 'subscriptions') {
      setSearchParams({ tab: 'subscriptions' });
    } else if (tabId === 'following') {
      setSearchParams({ tab: 'following' });
    } else if (tabId === 'analytics') {
      setSearchParams({ tab: 'analytics' });
    } else if (tabId === 'referrals') {
      setSearchParams({ tab: 'referrals' });
    } else if (tabId === 'api-keys') {
      setSearchParams({ tab: 'api-keys' });
    } else {
      setSearchParams({});
    }
  }

  function handleTabKeyDown(e, currentId) {
    const ids = visibleTabs.map((tab) => tab.id);
    const index = ids.indexOf(currentId);
    let nextIndex = null;
    if (e.key === 'ArrowRight') nextIndex = (index + 1) % ids.length;
    else if (e.key === 'ArrowLeft') nextIndex = (index - 1 + ids.length) % ids.length;
    else if (e.key === 'Home') nextIndex = 0;
    else if (e.key === 'End') nextIndex = ids.length - 1;
    if (nextIndex === null) return;
    e.preventDefault();
    const nextId = ids[nextIndex];
    setTab(nextId);
    document.getElementById(`tab-${nextId}`)?.focus();
  }

  if (!ready) {
    return (
      <main className="container" style={{ paddingTop: '2rem', paddingBottom: '3rem' }}>
        <p style={{ color: 'var(--color-text-hint)' }}>{t('dashboard.restoringSession')}</p>
      </main>
    );
  }
  if (!user) return <Navigate to="/login" replace />;

  const loading = activeTab === 'campaigns' ? loadingCampaigns : loadingContributions;

  return (
    <main className="container" style={{ paddingTop: '2rem', paddingBottom: '3rem' }}>
      <h1 style={{ fontSize: '1.6rem', fontWeight: 800, marginBottom: '1rem' }}>
        {t('dashboard.title')}
      </h1>

      {isCreator && <CreatorOnboardingChecklist user={user} campaigns={campaigns} stats={stats} />}

      <div className="campaign-card" style={{ marginBottom: '1rem', minHeight: 'auto' }}>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            gap: '0.75rem',
            flexWrap: 'wrap',
            alignItems: 'center',
          }}
        >
          <div>
            <strong>{t('dashboard.walletBalance')}</strong>
            <div
              style={{ color: 'var(--color-text-hint)', fontSize: '0.88rem', marginTop: '0.2rem' }}
            >
              {balanceLoading
                ? t('common.loading')
                : balance
                  ? Object.entries(balance)
                      .filter(([, v]) => Number(v) > 0)
                      .map(([code, val]) => `${Number(val).toLocaleString()} ${code}`)
                      .join(' · ') || t('dashboard.noFunds')
                  : t('dashboard.noFunds')}
              {user?.wallet_public_key && (
                <span style={{ marginLeft: '0.5rem' }}>
                  ·{' '}
                  <a
                    href={stellarExpertAccountUrl(user.wallet_public_key)}
                    target="_blank"
                    rel="noopener noreferrer"
                    style={{ color: 'var(--color-accent)' }}
                  >
                    {t('dashboard.viewOnStellarExpert')}
                  </a>
                </span>
              )}
            </div>
          </div>
          <button type="button" className="btn-primary" onClick={() => setShowDepositModal(true)}>
            {t('dashboard.addFunds')}
          </button>
        </div>
      </div>

      <div
        role="tablist"
        aria-label={t('dashboard.sectionsLabel')}
        aria-orientation="horizontal"
        style={{
          display: 'flex',
          gap: '0.5rem',
          marginBottom: '1.25rem',
          borderBottom: '1px solid var(--color-border)',
          paddingBottom: '0.5rem',
        }}
      >
        {visibleTabs.map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            id={`tab-${tab.id}`}
            aria-selected={activeTab === tab.id}
            aria-controls={`tabpanel-${tab.id}`}
            tabIndex={activeTab === tab.id ? 0 : -1}
            onClick={() => setTab(tab.id)}
            onKeyDown={(e) => handleTabKeyDown(e, tab.id)}
            style={{
              padding: '0.5rem 1rem',
              borderRadius: '8px',
              border: 'none',
              cursor: 'pointer',
              fontWeight: 600,
              fontSize: '0.9rem',
              background: activeTab === tab.id ? 'var(--color-accent)' : 'transparent',
              color: activeTab === tab.id ? 'var(--color-bg)' : 'var(--color-text-secondary)',
            }}
          >
            {tab.label ? tab.label : t(tab.labelKey)}
          </button>
        ))}
      </div>

      {error && <p className="alert alert--error">{error}</p>}

      {activeTab === 'campaigns' && (
        <section
          role="tabpanel"
          id="tabpanel-campaigns"
          aria-labelledby="tab-campaigns"
          tabIndex={0}
        >
          {loading ? (
            <p style={{ color: 'var(--color-text-hint)' }}>{t('dashboard.loadingCampaigns')}</p>
          ) : !isCreator ? (
            <p className="alert alert--info">
              {t('dashboard.noCreatedCampaigns')}{' '}
              <Link to="/campaigns/new" style={{ color: 'var(--color-accent)', fontWeight: 600 }}>
                {t('home.startCampaign')}
              </Link>{' '}
              {t('dashboard.noCreatedCampaignsHint')}
            </p>
          ) : (
            <>
              <div className="campaign-card" style={{ marginBottom: '1rem', minHeight: 'auto' }}>
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    gap: '0.75rem',
                    flexWrap: 'wrap',
                    alignItems: 'center',
                  }}
                >
                  <div>
                    <strong>{t('dashboard.identityVerification')}</strong>
                    <div
                      style={{
                        color: 'var(--color-text-hint)',
                        fontSize: '0.88rem',
                        marginTop: '0.2rem',
                      }}
                    >
                      {t('dashboard.status')}: {user?.kyc_status || t('dashboard.unverified')}
                      {user?.kyc_completed_at
                        ? ` • ${t('dashboard.completedOn', { date: new Date(user.kyc_completed_at).toLocaleDateString() })}`
                        : ''}
                    </div>
                  </div>
                  <VerificationBadge
                    status={user?.verification_status || user?.kyc_status}
                    tier={user?.verification_tier}
                    showTier
                  />
                </div>
                {kycRequired && user?.kyc_status !== 'verified' && (
                  <div style={{ marginTop: '0.85rem' }}>
                    <KycPrompt onUserUpdate={updateUser} />
                  </div>
                )}
              </div>

              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit,minmax(180px,1fr))',
                  gap: '0.75rem',
                  marginBottom: '1rem',
                }}
              >
                <div className="campaign-card">
                  <strong>{stats?.total_campaigns || 0}</strong>
                  <div>{t('dashboard.totalCampaigns')}</div>
                </div>
                <div className="campaign-card">
                  <strong>{Number(stats?.total_raised || 0).toLocaleString()}</strong>
                  <div>{t('dashboard.totalRaised')}</div>
                </div>
                <div className="campaign-card">
                  <strong>{stats?.active_campaigns || 0}</strong>
                  <div>{t('dashboard.active')}</div>
                </div>
                <div className="campaign-card">
                  <strong>{stats?.funded_campaigns || 0}</strong>
                  <div>{t('dashboard.funded')}</div>
                </div>
              </div>

              <div style={{ marginBottom: '1rem' }}>
                <Link to="/campaigns/new" style={{ color: 'var(--color-accent)', fontWeight: 600 }}>
                  {t('dashboard.createNewCampaign')}
                </Link>
              </div>

              {campaigns.length > 0 && <ActionCenter campaigns={campaigns} />}

              {campaigns.length === 0 ? (
                <p className="alert alert--info">{t('dashboard.noCampaigns')}</p>
              ) : (
                <>
                  <div
                    style={{
                      display: 'grid',
                      gap: '0.75rem',
                      opacity: isCampaignsPageLoading ? 0.5 : 1,
                      transition: 'opacity 0.2s',
                    }}
                  >
                    {campaigns.map((campaign) => {
                      const pct = progressPct(campaign).toFixed(1);
                      return (
                        <div
                          key={campaign.id}
                          className="campaign-card"
                          style={campaign.is_hidden ? { opacity: 0.6 } : undefined}
                        >
                          <div
                            style={{
                              display: 'flex',
                              justifyContent: 'space-between',
                              gap: '0.5rem',
                              flexWrap: 'wrap',
                              alignItems: 'center',
                            }}
                          >
                            <strong>{campaign.title}</strong>
                            <div style={{ display: 'flex', gap: '0.35rem', alignItems: 'center' }}>
                              {campaign.is_hidden && (
                                <span
                                  style={{
                                    fontSize: '0.72rem',
                                    fontWeight: 700,
                                    textTransform: 'uppercase',
                                    letterSpacing: '0.04em',
                                    padding: '0.15rem 0.5rem',
                                    borderRadius: '99px',
                                    background: 'var(--color-surface)',
                                    color: 'var(--color-text-hint)',
                                    opacity: 0.6,
                                  }}
                                >
                                  {t('dashboard.hidden')}
                                </span>
                              )}
                              <CampaignStatusBadge status={campaign.status} />
                            </div>
                          </div>
                          <div style={{ marginTop: '0.35rem', fontSize: '0.9rem' }}>
                            {Number(campaign.raised_amount).toLocaleString()} /{' '}
                            {Number(campaign.target_amount).toLocaleString()} {campaign.asset_type}
                          </div>
                          <div
                            style={{
                              background: 'var(--color-surface)',
                              borderRadius: '99px',
                              height: '6px',
                              marginTop: '0.35rem',
                            }}
                          >
                            <div
                              style={{
                                background: 'var(--color-accent)',
                                height: '6px',
                                borderRadius: '99px',
                                width: `${pct}%`,
                              }}
                            />
                          </div>
                          <div
                            style={{
                              marginTop: '0.35rem',
                              color: 'var(--color-text-hint)',
                              fontSize: '0.85rem',
                            }}
                          >
                            {t('dashboard.contributorsCount', {
                              count: campaign.contributor_count,
                            })}
                            {campaign.deadline
                              ? ` • ${t('dashboard.deadline', { date: new Date(campaign.deadline).toLocaleDateString() })}`
                              : ''}
                          </div>
                          <div
                            style={{
                              marginTop: '0.6rem',
                              display: 'flex',
                              gap: '0.75rem',
                              flexWrap: 'wrap',
                            }}
                          >
                            <Link
                              to={`/campaigns/${campaign.id}`}
                              style={{ color: 'var(--color-accent)', fontWeight: 600 }}
                            >
                              {t('dashboard.viewCampaign')}
                            </Link>
                            <Link
                              to={`/campaigns/${campaign.id}/share`}
                              style={{ color: 'var(--color-accent)', fontWeight: 600 }}
                            >
                              Share
                            </Link>
                            <button
                              type="button"
                              className="btn-secondary"
                              disabled={exportingCampaignId !== null}
                              aria-busy={exportingCampaignId === campaign.id}
                              onClick={() => handleExportContributions(campaign)}
                              style={{ fontSize: '0.82rem', padding: '0.3rem 0.8rem' }}
                            >
                              {exportingCampaignId === campaign.id
                                ? t('common.loading')
                                : t('dashboard.exportCsv')}
                            </button>
                            <button
                              type="button"
                              className="btn-secondary"
                              onClick={() => setBulkThankYouCampaignId(campaign.id)}
                              style={{ fontSize: '0.82rem', padding: '0.3rem 0.8rem' }}
                            >
                              {t('dashboard.sendThankYou')}
                            </button>
                            <button
                              type="button"
                              className="btn-secondary"
                              disabled={togglingVisibility !== null}
                              aria-busy={togglingVisibility === campaign.id}
                              onClick={() => handleToggleVisibility(campaign)}
                              style={{ fontSize: '0.82rem', padding: '0.3rem 0.8rem' }}
                            >
                              {togglingVisibility === campaign.id
                                ? t('common.loading')
                                : campaign.is_hidden
                                  ? t('dashboard.showCampaign')
                                  : t('dashboard.hideCampaign')}
                            </button>
                            {campaign.status === 'funded' && (
                              <Link
                                to={`/campaigns/${campaign.id}#withdrawals`}
                                style={{ color: 'var(--color-accent)', fontWeight: 600 }}
                              >
                                {campaign.has_milestones
                                  ? t('dashboard.manageMilestoneReleases')
                                  : t('dashboard.requestWithdrawal')}
                              </Link>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                  {campaignsTotalPages > 1 && (
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        marginTop: '1.5rem',
                        flexWrap: 'wrap',
                        gap: '1rem',
                      }}
                    >
                      <span style={{ fontSize: '0.9rem', color: 'var(--color-text-hint)' }}>
                        {t('dashboard.showingCampaignsOf', {
                          count: campaigns.length,
                          total: campaignsTotal,
                        })}
                      </span>
                      <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
                        <button
                          type="button"
                          className="btn-secondary"
                          disabled={campaignsPage === 1 || isCampaignsPageLoading}
                          onClick={() => setCampaignsPage((p) => Math.max(1, p - 1))}
                          style={{ padding: '0.3rem 0.8rem', fontSize: '0.85rem' }}
                        >
                          {t('dashboard.previous')}
                        </button>
                        <span style={{ fontSize: '0.9rem' }}>
                          {t('dashboard.pageOf', {
                            page: campaignsPage,
                            totalPages: campaignsTotalPages,
                          })}
                        </span>
                        <button
                          type="button"
                          className="btn-secondary"
                          disabled={campaignsPage === campaignsTotalPages || isCampaignsPageLoading}
                          onClick={() =>
                            setCampaignsPage((p) => Math.min(campaignsTotalPages, p + 1))
                          }
                          style={{ padding: '0.3rem 0.8rem', fontSize: '0.85rem' }}
                        >
                          {t('dashboard.next')}
                        </button>
                      </div>
                    </div>
                  )}
                </>
              )}
            </>
          )}
        </section>
      )}

      {activeTab === 'contributions' && (
        <section
          role="tabpanel"
          id="tabpanel-contributions"
          aria-labelledby="tab-contributions"
          tabIndex={0}
        >
          <ContributorDashboard />
        </section>
      )}

      {activeTab === 'subscriptions' && (
        <section
          role="tabpanel"
          id="tabpanel-subscriptions"
          aria-labelledby="tab-subscriptions"
          tabIndex={0}
        >
          <SubscriptionsPanel />
        </section>
      )}

      {activeTab === 'following' && (
        <section
          role="tabpanel"
          id="tabpanel-following"
          aria-labelledby="tab-following"
          tabIndex={0}
        >
          <FollowedCampaigns />
        </section>
      )}

      {activeTab === 'analytics' && isCreator && (
        <section
          role="tabpanel"
          id="tabpanel-analytics"
          aria-labelledby="tab-analytics"
          tabIndex={0}
        >
          <div style={{ marginBottom: '1rem' }}>
            <Link
              to="/dashboard/analytics"
              style={{ color: 'var(--color-accent)', fontWeight: 600, fontSize: '0.9rem' }}
            >
              Open Full Analytics Dashboard →
            </Link>
          </div>
          {/* Dashboard-wide trend */}
          <div className="campaign-card" style={{ marginBottom: '1rem', minHeight: 'auto' }}>
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                flexWrap: 'wrap',
                gap: '0.5rem',
                marginBottom: '0.75rem',
              }}
            >
              <strong>{t('dashboard.contributionsLast30Days')}</strong>
              {dashAnalytics?.recent_trend?.length > 0 && (
                <button
                  type="button"
                  className="btn-primary"
                  style={{ fontSize: '0.82rem', padding: '0.3rem 0.8rem' }}
                  onClick={() => exportCSV(dashAnalytics.recent_trend, 'contributions_trend.csv')}
                >
                  {t('dashboard.exportCsv')}
                </button>
              )}
            </div>
            <React.Suspense
              fallback={
                <p style={{ color: 'var(--color-text-hint)', fontSize: '0.9rem' }}>
                  Loading chart…
                </p>
              }
            >
              <MiniLineChart
                data={dashAnalytics?.recent_trend}
                dataKey="total_amount"
                label={t('dashboard.amount')}
              />
            </React.Suspense>
            {dashAnalytics?.overview && (
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit,minmax(140px,1fr))',
                  gap: '0.5rem',
                  marginTop: '0.75rem',
                }}
              >
                {[
                  [
                    t('dashboard.analyticsOverview.totalRaised'),
                    Number(dashAnalytics.overview.total_raised).toLocaleString(),
                  ],
                  [
                    t('dashboard.analyticsOverview.contributions'),
                    dashAnalytics.overview.total_contributions,
                  ],
                  [
                    t('dashboard.analyticsOverview.uniqueContributors'),
                    dashAnalytics.overview.unique_contributors,
                  ],
                  [
                    t('dashboard.analyticsOverview.avgContribution'),
                    Number(dashAnalytics.overview.avg_contribution).toLocaleString(undefined, {
                      maximumFractionDigits: 2,
                    }),
                  ],
                ].map(([label, val]) => (
                  <div
                    key={label}
                    className="campaign-card"
                    style={{ minHeight: 'auto', padding: '0.6rem 0.75rem' }}
                  >
                    <strong style={{ fontSize: '1rem' }}>{val}</strong>
                    <div style={{ fontSize: '0.78rem', color: 'var(--color-text-hint)' }}>
                      {label}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Funding velocity curves — daily raised per campaign (#593) */}
          {dashAnalytics?.funding_velocity?.length > 0 && (
            <div className="campaign-card" style={{ marginBottom: '1rem', minHeight: 'auto' }}>
              <strong style={{ display: 'block', marginBottom: '0.6rem' }}>
                Funding Velocity (last 60 days)
              </strong>
              <React.Suspense
                fallback={
                  <p style={{ color: 'var(--color-text-hint)', fontSize: '0.9rem' }}>
                    Loading chart…
                  </p>
                }
              >
                <MiniLineChart
                  data={dashAnalytics.funding_velocity}
                  dataKey="daily_amount"
                  label="Amount"
                />
              </React.Suspense>
            </div>
          )}

          {/* Contributor retention — new vs returning by month (#593) */}
          {dashAnalytics?.contributor_retention?.length > 0 && (
            <div className="campaign-card" style={{ marginBottom: '1rem', minHeight: 'auto' }}>
              <strong style={{ display: 'block', marginBottom: '0.6rem' }}>
                Contributor Retention (last 6 months)
              </strong>
              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.82rem' }}>
                  <thead>
                    <tr
                      style={{ borderBottom: '2px solid var(--color-border)', textAlign: 'left' }}
                    >
                      <th style={{ padding: '0.3rem 0.5rem' }}>Month</th>
                      <th style={{ padding: '0.3rem 0.5rem', textAlign: 'center' }}>New</th>
                      <th style={{ padding: '0.3rem 0.5rem', textAlign: 'center' }}>Returning</th>
                      <th style={{ padding: '0.3rem 0.5rem', textAlign: 'center' }}>Retention %</th>
                    </tr>
                  </thead>
                  <tbody>
                    {dashAnalytics.contributor_retention.map((r) => {
                      const total = (r.new_count || 0) + (r.returning_count || 0);
                      const pct = total > 0 ? Math.round((r.returning_count / total) * 100) : 0;
                      return (
                        <tr
                          key={r.month}
                          style={{ borderBottom: '1px solid var(--color-border-lighter)' }}
                        >
                          <td style={{ padding: '0.3rem 0.5rem', fontWeight: 600 }}>{r.month}</td>
                          <td style={{ padding: '0.3rem 0.5rem', textAlign: 'center' }}>
                            {r.new_count}
                          </td>
                          <td style={{ padding: '0.3rem 0.5rem', textAlign: 'center' }}>
                            {r.returning_count}
                          </td>
                          <td style={{ padding: '0.3rem 0.5rem', textAlign: 'center' }}>{pct}%</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Referral conversion rate — clicks vs contributions (#593) */}
          {dashAnalytics?.referral_conversion?.length > 0 && (
            <div className="campaign-card" style={{ marginBottom: '1rem', minHeight: 'auto' }}>
              <strong style={{ display: 'block', marginBottom: '0.6rem' }}>
                Referral Conversion
              </strong>
              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.82rem' }}>
                  <thead>
                    <tr
                      style={{ borderBottom: '2px solid var(--color-border)', textAlign: 'left' }}
                    >
                      <th style={{ padding: '0.3rem 0.5rem' }}>Referral Code</th>
                      <th style={{ padding: '0.3rem 0.5rem', textAlign: 'center' }}>Clicks</th>
                      <th style={{ padding: '0.3rem 0.5rem', textAlign: 'center' }}>
                        Contributions
                      </th>
                      <th style={{ padding: '0.3rem 0.5rem', textAlign: 'center' }}>Conversion</th>
                    </tr>
                  </thead>
                  <tbody>
                    {dashAnalytics.referral_conversion.map((r) => (
                      <tr
                        key={r.referral_code}
                        style={{ borderBottom: '1px solid var(--color-border-lighter)' }}
                      >
                        <td
                          style={{
                            padding: '0.3rem 0.5rem',
                            fontFamily: 'monospace',
                            fontSize: '0.78rem',
                          }}
                        >
                          {r.referral_code}
                        </td>
                        <td style={{ padding: '0.3rem 0.5rem', textAlign: 'center' }}>
                          {r.click_count}
                        </td>
                        <td style={{ padding: '0.3rem 0.5rem', textAlign: 'center' }}>
                          {r.contribution_count}
                        </td>
                        <td style={{ padding: '0.3rem 0.5rem', textAlign: 'center' }}>
                          {r.conversion_rate}%
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Per-campaign drill-down */}
          <div className="campaign-card" style={{ minHeight: 'auto' }}>
            <strong style={{ display: 'block', marginBottom: '0.6rem' }}>
              {t('dashboard.perCampaignAnalytics')}
            </strong>
            {campaigns.length === 0 ? (
              <p style={{ color: 'var(--color-text-hint)', fontSize: '0.9rem' }}>
                {t('dashboard.noCampaigns')}
              </p>
            ) : (
              <div
                style={{
                  display: 'flex',
                  gap: '0.5rem',
                  flexWrap: 'wrap',
                  marginBottom: '0.75rem',
                }}
              >
                {campaigns.map((c) => (
                  <div key={c.id} style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => loadCampaignAnalytics(c.id)}
                      style={{
                        padding: '0.3rem 0.75rem',
                        borderRadius: 8,
                        border: '1px solid var(--color-border)',
                        cursor: 'pointer',
                        fontWeight: 600,
                        fontSize: '0.82rem',
                        background:
                          selectedCampaignId === c.id ? 'var(--color-accent)' : 'transparent',
                        color: selectedCampaignId === c.id ? '#fff' : 'var(--color-text-secondary)',
                      }}
                    >
                      {c.title}
                    </button>
                    <Link
                      to={`/dashboard/analytics/${c.id}`}
                      style={{
                        color: 'var(--color-accent)',
                        fontSize: '0.78rem',
                        fontWeight: 600,
                        whiteSpace: 'nowrap',
                      }}
                    >
                      Deep Dive →
                    </Link>
                  </div>
                ))}
              </div>
            )}

            {analyticsLoading && (
              <p style={{ color: 'var(--color-text-hint)', fontSize: '0.9rem' }}>
                {t('common.loading')}
              </p>
            )}

            {campaignAnalytics && !analyticsLoading && (
              <>
                {/* Summary row */}
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fit,minmax(140px,1fr))',
                    gap: '0.5rem',
                    marginBottom: '0.75rem',
                  }}
                >
                  {[
                    [
                      t('dashboard.analyticsOverview.totalRaised'),
                      `${Number(campaignAnalytics.campaign.raised_amount).toLocaleString()} ${campaignAnalytics.campaign.asset_type}`,
                    ],
                    [
                      t('dashboard.analyticsOverview.contributions'),
                      campaignAnalytics.summary.total_contributions,
                    ],
                    [
                      t('dashboard.analyticsOverview.uniqueContributors'),
                      campaignAnalytics.summary.unique_contributors,
                    ],
                    [
                      t('dashboard.analyticsOverview.avgContribution'),
                      Number(campaignAnalytics.summary.avg_contribution).toLocaleString(undefined, {
                        maximumFractionDigits: 2,
                      }),
                    ],
                  ].map(([label, val]) => (
                    <div
                      key={label}
                      className="campaign-card"
                      style={{ minHeight: 'auto', padding: '0.6rem 0.75rem' }}
                    >
                      <strong style={{ fontSize: '1rem' }}>{val}</strong>
                      <div style={{ fontSize: '0.78rem', color: 'var(--color-text-hint)' }}>
                        {label}
                      </div>
                    </div>
                  ))}
                </div>

                {/* Contributor stats card */}
                {campaignContributors && (
                  <div
                    className="campaign-card"
                    style={{ minHeight: 'auto', marginBottom: '0.75rem', padding: '0.75rem' }}
                  >
                    <strong style={{ fontSize: '0.9rem' }}>
                      {t('dashboard.contributorStats')}
                    </strong>
                    <div
                      style={{
                        marginTop: '0.4rem',
                        display: 'flex',
                        gap: '1.5rem',
                        flexWrap: 'wrap',
                        fontSize: '0.88rem',
                      }}
                    >
                      <span>
                        {t('dashboard.firstTime')}:{' '}
                        <strong>{campaignContributors.first_time_contributors ?? 0}</strong>
                      </span>
                      <span>
                        {t('dashboard.returning')}:{' '}
                        <strong>{campaignContributors.repeat_contributors ?? 0}</strong>
                      </span>
                      {campaignContributors.repeat_contributors > 0 && (
                        <span>
                          {t('dashboard.returnRate')}:{' '}
                          <strong>
                            {(
                              (campaignContributors.repeat_contributors /
                                ((campaignContributors.repeat_contributors || 0) +
                                  (campaignContributors.first_time_contributors || 0))) *
                              100
                            ).toFixed(0)}
                            %
                          </strong>
                        </span>
                      )}
                    </div>
                    {campaignContributors.country_breakdown?.length > 0 && (
                      <div style={{ marginTop: '0.5rem', fontSize: '0.85rem' }}>
                        <span style={{ color: 'var(--color-text-hint)' }}>
                          {t('dashboard.topCountry')}:{' '}
                        </span>
                        <strong>{campaignContributors.country_breakdown[0].country}</strong>
                        <span style={{ color: 'var(--color-text-hint)' }}>
                          {' '}
                          (
                          {campaignContributors.country_breakdown
                            .map((c) => `${c.country} ${c.contributor_count}`)
                            .slice(0, 3)
                            .join(' · ')}
                          )
                        </span>
                      </div>
                    )}
                  </div>
                )}

                {campaignBackers && (
                  <React.Suspense
                    fallback={
                      <p style={{ color: 'var(--color-text-hint)', fontSize: '0.9rem' }}>
                        Loading chart…
                      </p>
                    }
                  >
                    <BackerInsightsCard
                      data={campaignBackers}
                      assetType={campaignAnalytics?.campaign?.asset_type || 'XLM'}
                    />
                  </React.Suspense>
                )}

                {/* Time-series chart */}
                <strong style={{ display: 'block', marginBottom: '0.4rem', fontSize: '0.9rem' }}>
                  {t('dashboard.contributionsOverTime')}
                </strong>
                <React.Suspense
                  fallback={
                    <p style={{ color: 'var(--color-text-hint)', fontSize: '0.9rem' }}>
                      Loading chart…
                    </p>
                  }
                >
                  <MiniLineChart
                    data={campaignAnalytics.daily_buckets}
                    dataKey="total_amount"
                    label={t('dashboard.amount')}
                  />
                </React.Suspense>

                {/* Milestone funnel */}
                <MilestoneFunnel campaignId={selectedCampaignId} />

                {/* CSV export */}
                {campaignAnalytics.daily_buckets?.length > 0 && (
                  <button
                    type="button"
                    className="btn-primary"
                    style={{ marginTop: '0.75rem', fontSize: '0.82rem', padding: '0.3rem 0.8rem' }}
                    onClick={() =>
                      exportCSV(
                        campaignAnalytics.daily_buckets.map((r) => ({
                          date: r.day,
                          contributions: r.contribution_count,
                          amount: r.total_amount,
                        })),
                        `campaign_${selectedCampaignId}_analytics.csv`
                      )
                    }
                  >
                    {t('dashboard.exportCsv')}
                  </button>
                )}

                {/* Contributions list with individual thank-you */}
                {campaignContributions.length > 0 && !contributionsLoading && (
                  <div
                    className="campaign-card"
                    style={{ minHeight: 'auto', marginTop: '0.75rem' }}
                  >
                    <strong
                      style={{ display: 'block', marginBottom: '0.6rem', fontSize: '0.9rem' }}
                    >
                      {t('dashboard.contributors')}
                    </strong>
                    <div style={{ maxHeight: '300px', overflowY: 'auto' }}>
                      {campaignContributions.map((ct) => (
                        <div
                          key={ct.id}
                          style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            padding: '0.4rem 0',
                            borderBottom: '1px solid var(--color-border-lighter)',
                            fontSize: '0.85rem',
                          }}
                        >
                          <span>
                            {ct.display_name || ct.sender_public_key?.slice(0, 8) + '…'}{' '}
                            <span style={{ color: 'var(--color-text-hint)' }}>
                              · {Number(ct.amount).toLocaleString()} {ct.asset} ·{' '}
                              {new Date(ct.created_at).toLocaleDateString()}
                            </span>
                          </span>
                          <button
                            type="button"
                            className="btn-secondary"
                            onClick={() =>
                              setIndividualThankYouContribution({
                                id: ct.id,
                                display_name: ct.display_name || 'contributor',
                              })
                            }
                            style={{ fontSize: '0.78rem', padding: '0.2rem 0.6rem' }}
                          >
                            {t('dashboard.sendThankYou')}
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        </section>
      )}

      {activeTab === 'referrals' && isCreator && (
        <section
          role="tabpanel"
          id="tabpanel-referrals"
          aria-labelledby="tab-referrals"
          tabIndex={0}
        >
          {referralLoading ? (
            <p style={{ color: 'var(--color-text-hint)' }}>{t('dashboard.loadingReferrals')}</p>
          ) : campaigns.length === 0 ? (
            <p className="alert alert--info">
              {t('dashboard.noReferralCampaigns')}{' '}
              <Link to="/campaigns/new" style={{ color: 'var(--color-accent)', fontWeight: 600 }}>
                {t('dashboard.createCampaign')}
              </Link>{' '}
              {t('dashboard.startTrackingReferrals')}
            </p>
          ) : (
            <div style={{ display: 'grid', gap: '0.75rem' }}>
              {campaigns.map((campaign) => {
                const refs = referralData[campaign.id] || [];
                const totalClicks = refs.reduce((s, r) => s + r.click_count, 0);
                const totalContributions = refs.reduce((s, r) => s + r.contribution_count, 0);
                return (
                  <div key={campaign.id} className="campaign-card">
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        gap: '0.5rem',
                        flexWrap: 'wrap',
                        alignItems: 'center',
                        marginBottom: '0.75rem',
                      }}
                    >
                      <Link
                        to={`/campaigns/${campaign.id}`}
                        style={{ color: 'var(--color-accent)', fontWeight: 700 }}
                      >
                        {campaign.title}
                      </Link>
                      <CampaignStatusBadge status={campaign.status} />
                    </div>
                    {refs.length === 0 ? (
                      <p style={{ color: 'var(--color-text-hint)', fontSize: '0.85rem' }}>
                        {t('dashboard.noReferralActivity')}
                      </p>
                    ) : (
                      <>
                        <div
                          style={{
                            display: 'flex',
                            gap: '1rem',
                            marginBottom: '0.75rem',
                            fontSize: '0.85rem',
                          }}
                        >
                          <span>
                            <strong>{totalClicks}</strong> {t('dashboard.totalClicks')}
                          </span>
                          <span>
                            <strong>{totalContributions}</strong> {t('dashboard.totalConversions')}
                          </span>
                        </div>
                        <table
                          style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.82rem' }}
                        >
                          <thead>
                            <tr
                              style={{
                                borderBottom: '2px solid var(--color-border)',
                                textAlign: 'left',
                              }}
                            >
                              <th style={{ padding: '0.35rem 0.5rem' }}>
                                {t('dashboard.referrer')}
                              </th>
                              <th style={{ padding: '0.35rem 0.5rem', textAlign: 'center' }}>
                                {t('dashboard.clicks')}
                              </th>
                              <th style={{ padding: '0.35rem 0.5rem', textAlign: 'center' }}>
                                {t('dashboard.conversions')}
                              </th>
                              <th style={{ padding: '0.35rem 0.5rem', textAlign: 'center' }}>
                                {t('dashboard.rate')}
                              </th>
                            </tr>
                          </thead>
                          <tbody>
                            {refs.map((r) => (
                              <tr
                                key={r.referral_code}
                                style={{ borderBottom: '1px solid var(--color-border-lighter)' }}
                              >
                                <td style={{ padding: '0.35rem 0.5rem', fontWeight: 600 }}>
                                  {r.referrer_name}
                                </td>
                                <td style={{ padding: '0.35rem 0.5rem', textAlign: 'center' }}>
                                  {r.click_count}
                                </td>
                                <td style={{ padding: '0.35rem 0.5rem', textAlign: 'center' }}>
                                  {r.contribution_count}
                                </td>
                                <td style={{ padding: '0.35rem 0.5rem', textAlign: 'center' }}>
                                  {r.click_count > 0
                                    ? `${((r.contribution_count / r.click_count) * 100).toFixed(0)}%`
                                    : '-'}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {activeTab === 'api-keys' && (
        <section role="tabpanel" id="tabpanel-api-keys" aria-labelledby="tab-api-keys" tabIndex={0}>
          <ApiKeysPanel />
        </section>
      )}

      {showDepositModal && (
        <DepositModal
          onClose={() => setShowDepositModal(false)}
          onSuccess={() => {
            api
              .getMyBalance()
              .then((d) => setBalance(d.balance))
              .catch(() => {});
          }}
        />
      )}

      {thankYouSent && (
        <div
          style={{
            position: 'fixed',
            bottom: '1.5rem',
            right: '1.5rem',
            background: '#22c55e',
            color: '#fff',
            padding: '0.75rem 1.25rem',
            borderRadius: '8px',
            fontSize: '0.9rem',
            fontWeight: 600,
            boxShadow: '0 4px 12px rgba(0,0,0,0.15)',
            zIndex: 1001,
          }}
        >
          {thankYouSent}
          <button
            type="button"
            onClick={() => setThankYouSent('')}
            style={{
              background: 'none',
              border: 'none',
              color: '#fff',
              marginLeft: '0.75rem',
              cursor: 'pointer',
              fontWeight: 700,
              fontSize: '1rem',
            }}
          >
            x
          </button>
        </div>
      )}

      {bulkThankYouCampaignId && (
        <ThankYouModal
          campaignId={bulkThankYouCampaignId}
          onClose={() => setBulkThankYouCampaignId(null)}
          onSent={() => setThankYouSent(t('thankYou.sent'))}
        />
      )}

      {individualThankYouContribution && (
        <ThankYouModal
          campaignId={selectedCampaignId}
          contribution={individualThankYouContribution}
          onClose={() => setIndividualThankYouContribution(null)}
          onSent={() => setThankYouSent(t('thankYou.sent'))}
        />
      )}
    </main>
  );
}
