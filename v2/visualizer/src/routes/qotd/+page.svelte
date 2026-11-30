<script lang="ts">
  import { getContext, onMount } from 'svelte';
  import type { QuestionStore } from '$lib/stores/questionStore';
  import { formatDate } from '$lib/utils/time';
  import { supabase } from '$lib/supabase';
  import MemberAvatar from '$lib/components/MemberAvatar.svelte';
  import EmptyState from '$lib/components/EmptyState.svelte';
  import SessionsSubnav from '$lib/components/SessionsSubnav.svelte';
  import { QOTD_RE, qotdNumber } from '$lib/utils/qotd';

  interface DeckFile {
    label: string | null;
    format: string;
    url: string | null;
  }
  interface Standalone {
    id: string;
    title: string;
    host: string | null;
    date: string;
    date_approx: boolean;
    files: DeckFile[];
  }
  interface DecksManifest {
    series: unknown[];
    standalone: Standalone[];
    total_bytes: number;
  }

  let { data } = $props();
  const decks = data.decks as DecksManifest;

  const store = getContext<QuestionStore>('store');
  const usernameCtx = getContext<{ value: string } | undefined>('username');
  const loginPromptCtx = getContext<{ value: boolean } | undefined>('loginPrompt');

  type PastQotd = {
    id: string;
    date: string;
    host: string | null;
    title: string;
    questionCount: number | null;
    recordingUrl: string | null;
    isDeckOnly: boolean;
  };

  // Past rounds come from two sources: real extracted sessions whose theme
  // reads "QOTD #n" (the vast majority), plus a handful of decks.json
  // standalone entries that are recording-only placeholders with no
  // imported Q&A (e.g. qotd-100, qotd-200) and so never got a matching
  // `deck-<id>` session synthesized for them. `covered` skips any deck
  // entry that *does* already have a session (its files are attached onto
  // that session already, so listing it twice would duplicate it).
  const pastQotd = $derived.by((): PastQotd[] => {
    const sessions = store.getSessions();
    const fromSessions: PastQotd[] = sessions
      .filter(s => QOTD_RE.test(s.theme ?? '') || QOTD_RE.test(s.summary ?? ''))
      .map(s => ({
        id: s.id,
        date: s.date,
        host: s.quizmaster,
        title: s.theme ?? s.summary ?? `${s.quizmaster}'s QOTD`,
        questionCount: s.question_count,
        recordingUrl: s.files?.find(f => f.format === 'recording')?.url ?? null,
        isDeckOnly: false,
      }));
    const covered = new Set(fromSessions.map(s => s.id));
    const fromDecks: PastQotd[] = decks.standalone
      .filter(d => (QOTD_RE.test(d.id) || QOTD_RE.test(d.title)) && !covered.has(`deck-${d.id}`))
      .map(d => ({
        id: `deck-${d.id}`,
        date: d.date,
        host: d.host,
        title: d.title,
        questionCount: null,
        recordingUrl: d.files.find(f => f.format === 'recording')?.url ?? null,
        isDeckOnly: true,
      }));
    return [...fromSessions, ...fromDecks].sort((a, b) => b.date.localeCompare(a.date));
  });

  const qotdByDate = $derived.by(() => {
    const m = new Map<string, PastQotd>();
    for (const r of pastQotd) m.set(r.date, r);
    return m;
  });

  // A small local calendar grid, styled to match this page's gold identity
  // rather than the site-wide (user-themeable) BaseCalendar used elsewhere —
  // same grid-building approach as CalendarSidebar.svelte.
  type CalCell = { day: number; dateStr: string; inMonth: boolean };
  const CAL_WEEKDAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];
  const CAL_MONTH_NAMES = ['January','February','March','April','May','June',
                           'July','August','September','October','November','December'];

  function buildCalGrid(y: number, m: number): CalCell[] {
    const firstDay = new Date(y, m - 1, 1).getDay();
    const daysInMonth = new Date(y, m, 0).getDate();
    const daysInPrev = new Date(y, m - 1, 0).getDate();
    const cells: CalCell[] = [];
    for (let i = firstDay - 1; i >= 0; i--) {
      const d = daysInPrev - i;
      const pm = m === 1 ? 12 : m - 1;
      const py = m === 1 ? y - 1 : y;
      cells.push({ day: d, dateStr: `${py}-${String(pm).padStart(2, '0')}-${String(d).padStart(2, '0')}`, inMonth: false });
    }
    for (let d = 1; d <= daysInMonth; d++) {
      cells.push({ day: d, dateStr: `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`, inMonth: true });
    }
    const remaining = (7 - (cells.length % 7)) % 7;
    const nm = m === 12 ? 1 : m + 1;
    const ny = m === 12 ? y + 1 : y;
    for (let d = 1; d <= remaining; d++) {
      cells.push({ day: d, dateStr: `${ny}-${String(nm).padStart(2, '0')}-${String(d).padStart(2, '0')}`, inMonth: false });
    }
    return cells;
  }

  // Routes to the questions asked that date, not the session page directly -
  // for deck-only placeholder rounds (no extracted questions yet) this
  // correctly shows an empty result, which reflects the real data state.
  function qotdDateHref(round: PastQotd): string {
    return `/?dateFrom=${round.date}&dateTo=${round.date}`;
  }

  // Who's hosted the most rounds — counts real sessions only (deck-only
  // recording placeholders have an unreliable/often-null host).
  const hostLeaderboard = $derived.by(() => {
    const counts = new Map<string, number>();
    for (const r of pastQotd) {
      if (r.isDeckOnly || !r.host) continue;
      counts.set(r.host, (counts.get(r.host) ?? 0) + 1);
    }
    return [...counts.entries()]
      .map(([host, count]) => ({ host, count }))
      .sort((a, b) => b.count - a.count || a.host.localeCompare(b.host));
  });

  // The group's de facto fallback host when a date goes unclaimed: whoever's
  // hosted the most rounds all-time (currently Abhishek Vats, by a wide
  // margin — 56 vs. the #2 host's 10). Computed rather than hardcoded so it
  // keeps tracking reality as the leaderboard shifts.
  const defaultHost = $derived(hostLeaderboard[0]?.host ?? null);
  const topHostCount = $derived(hostLeaderboard[0]?.count ?? 0);

  const tabs = [
    { id: 'history', label: 'Past rounds' },
    { id: 'hosts', label: 'Hosts' },
  ] as const;
  let activeTab = $state<(typeof tabs)[number]['id']>('history');

  // ── Hosting signups (qotd_signups table: date + username, no cap per date) ──
  let signups = $state<{ date: string; username: string }[]>([]);

  onMount(async () => {
    const { data: rows } = await supabase.from('qotd_signups').select('date, username').order('date');
    if (rows) signups = rows;
  });

  const signupsByDate = $derived.by(() => {
    const m = new Map<string, string[]>();
    for (const s of signups) {
      if (!m.has(s.date)) m.set(s.date, []);
      m.get(s.date)!.push(s.username);
    }
    return m;
  });

  const todayStr = new Date().toISOString().slice(0, 10);

  // Next 14 days, today first — a flat, scannable list beats a full month
  // calendar for "who's hosting soon", which is almost always a near-term
  // question.
  const upcomingDates = $derived.by(() => {
    const dates: string[] = [];
    const d = new Date();
    for (let i = 0; i < 14; i++) {
      dates.push(d.toISOString().slice(0, 10));
      d.setDate(d.getDate() + 1);
    }
    return dates;
  });
  const nextDate = $derived(upcomingDates[0]);
  const laterDates = $derived(upcomingDates.slice(1));

  function hostsFor(date: string): string[] { return signupsByDate.get(date) ?? []; }
  function amSignedUpFor(date: string): boolean {
    return !!usernameCtx?.value && hostsFor(date).includes(usernameCtx.value);
  }

  // Bounded by the earliest past round through whichever is later: the
  // latest past round, or the end of the "Coming up" window above - so the
  // calendar can always reach however far that window shows, even between
  // rounds, and the two stay in sync automatically.
  const calBounds = $derived.by(() => {
    const roundDates = pastQotd.map(r => r.date).sort();
    const latest = [roundDates.at(-1), upcomingDates.at(-1)]
      .filter((d): d is string => !!d)
      .sort()
      .at(-1) ?? todayStr;
    return { earliest: roundDates.at(0) ?? todayStr, latest };
  });
  const [initCalYear, initCalMonth] = calBounds.latest.split('-').map(Number);
  let calYear = $state(initCalYear);
  let calMonth = $state(initCalMonth);

  const canCalGoPrev = $derived.by(() => {
    const [minY, minM] = calBounds.earliest.split('-').map(Number);
    return calYear > minY || (calYear === minY && calMonth > minM);
  });
  const canCalGoNext = $derived.by(() => {
    const [maxY, maxM] = calBounds.latest.split('-').map(Number);
    return calYear < maxY || (calYear === maxY && calMonth < maxM);
  });
  function prevCalMonth() {
    if (!canCalGoPrev) return;
    if (calMonth === 1) { calYear--; calMonth = 12; } else calMonth--;
  }
  function nextCalMonth() {
    if (!canCalGoNext) return;
    if (calMonth === 12) { calYear++; calMonth = 1; } else calMonth++;
  }
  const calGrid = $derived(buildCalGrid(calYear, calMonth));

  const nextHosts = $derived(hostsFor(nextDate));
  const nextSignedUp = $derived(amSignedUpFor(nextDate));
  const openInNext14 = $derived(upcomingDates.filter(d => hostsFor(d).length === 0).length);

  const WEEKDAYS_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  function weekdayAbbr(dateStr: string): string {
    const [y, m, d] = dateStr.split('-').map(Number);
    return WEEKDAYS_SHORT[new Date(y, m - 1, d).getDay()];
  }
  function dayNum(dateStr: string): number {
    return Number(dateStr.split('-')[2]);
  }
  const MONTHS_SHORT = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  function monthAbbr(dateStr: string): string {
    return MONTHS_SHORT[Number(dateStr.split('-')[1]) - 1];
  }

  async function toggleSignup(date: string) {
    const user = usernameCtx?.value || '';
    if (!user) { if (loginPromptCtx) loginPromptCtx.value = true; return; }
    if (date < todayStr) return;
    const already = signups.some(s => s.date === date && s.username === user);
    if (already) {
      signups = signups.filter(s => !(s.date === date && s.username === user));
      await supabase.from('qotd_signups').delete().eq('date', date).eq('username', user);
    } else {
      signups = [...signups, { date, username: user }];
      await supabase.from('qotd_signups').upsert({ date, username: user }, { onConflict: 'date,username' });
    }
  }
</script>

<svelte:head>
  <title>QOTD — KVizzing</title>
</svelte:head>

<div class="space-y-6">
  <SessionsSubnav active="qotd" />

  <!-- QOTD gets its own warm/gold identity, distinct from the rest of the
       site — same data and auth, just a different look, the way the group's
       separate Gauntlet site (kvizzing-gauntlet.web.app) reads differently
       from this archive while sharing the same people. Colors pulled from
       that site's computed styles: cream #F6F4EF/#F0ECE4, ink #1D1B17,
       gold accent #A8740F. -->
  <div class="rounded-3xl border border-[#E7E1D4] dark:border-[#3C3326] bg-[#F6F4EF] dark:bg-[#211D17] p-6 sm:p-10 space-y-8">

    <!-- Header -->
    <div class="text-center">
      <div class="w-12 h-12 mx-auto rounded-full bg-[#A8740F] text-white flex items-center justify-center text-xl font-extrabold shadow-sm mb-3">?</div>
      <h1 class="text-3xl sm:text-4xl font-extrabold tracking-tight text-[#1D1B17] dark:text-[#F3EDE2]">Question of the Day</h1>
      <p class="text-sm text-[#8A8072] dark:text-[#A89D8A] mt-2 max-w-md mx-auto">Sign up to run QOTD on an upcoming date — multiple people can take the same day.</p>
    </div>

    <!-- Next-up hero, Gauntlet "reigning champion" style -->
    <div class="max-w-xl mx-auto rounded-2xl border-2 border-[#A8740F]/25 bg-white dark:bg-[#2B251D] p-6 sm:p-8 text-center shadow-sm">
      <p class="text-xs font-bold text-[#A8740F] uppercase tracking-[0.2em]">Next up</p>
      <h2 class="text-2xl sm:text-3xl font-extrabold text-[#1D1B17] dark:text-[#F3EDE2] mt-1">{formatDate(nextDate)}</h2>
      {#if nextHosts.length > 0}
        <div class="flex items-center justify-center flex-wrap gap-2 mt-3">
          {#each nextHosts as host}
            <a href="/member/{encodeURIComponent(host)}" class="flex items-center gap-1.5 bg-[#A8740F]/10 hover:bg-[#A8740F]/20 rounded-full pl-1 pr-2.5 py-1 transition-colors">
              <MemberAvatar username={host} size="xs" />
              <span class="text-xs font-medium text-[#1D1B17] dark:text-[#F3EDE2]">{host}</span>
            </a>
          {/each}
        </div>
      {:else}
        <p class="text-sm text-[#8A8072] dark:text-[#A89D8A] mt-2">
          No one's signed up{#if defaultHost}&nbsp;— defaults to <a href="/member/{encodeURIComponent(defaultHost)}" class="font-semibold text-[#1D1B17] dark:text-[#F3EDE2] hover:text-[#A8740F] underline decoration-[#A8740F]/40 underline-offset-2">{defaultHost}</a>{/if}
        </p>
      {/if}
      <button
        onclick={() => toggleSignup(nextDate)}
        class="mt-5 px-6 py-2.5 rounded-lg text-sm font-semibold transition-colors shadow-sm
          {nextSignedUp ? 'bg-[#A8740F]/10 text-[#A8740F] hover:bg-[#A8740F]/20' : 'bg-[#A8740F] text-white hover:bg-[#8F620C]'}"
      >
        {nextSignedUp ? "Cancel my signup" : "I'll host this one"}
      </button>

      <!-- Stat row -->
      <div class="grid grid-cols-3 gap-3 mt-6 pt-6 border-t border-[#E7E1D4] dark:border-[#3C3326]">
        <div>
          <p class="text-xl font-extrabold text-[#A8740F]">{pastQotd.length}</p>
          <p class="text-[10px] font-semibold uppercase tracking-wide text-[#8A8072] dark:text-[#A89D8A] mt-0.5">Total rounds</p>
        </div>
        <div>
          <p class="text-xl font-extrabold text-[#A8740F] truncate" title={defaultHost ?? ''}>{topHostCount}</p>
          <p class="text-[10px] font-semibold uppercase tracking-wide text-[#8A8072] dark:text-[#A89D8A] mt-0.5">{defaultHost ? `${defaultHost.split(' ')[0]}'s rounds` : 'Top host'}</p>
        </div>
        <div>
          <p class="text-xl font-extrabold text-[#A8740F]">{openInNext14}</p>
          <p class="text-[10px] font-semibold uppercase tracking-wide text-[#8A8072] dark:text-[#A89D8A] mt-0.5">Open, next 14d</p>
        </div>
      </div>
    </div>

    <!-- Coming up — one click on a day signs you up (or cancels, if it's already you) -->
    <div class="space-y-3">
      <div class="flex items-baseline gap-2">
        <h2 class="text-sm font-semibold text-[#8A8072] dark:text-[#A89D8A]">Coming up</h2>
        <span class="text-xs text-[#A8974A] dark:text-[#C9B27B]">Click a day to sign up to host (or cancel if it's already you)</span>
      </div>
      <div class="grid grid-cols-7 gap-3">
        {#each laterDates as date}
          {@const hosts = hostsFor(date)}
          {@const mine = amSignedUpFor(date)}
          {@const names = hosts.length > 0 ? hosts.map(h => h.split(' ')[0]).join(', ') : (defaultHost ? defaultHost.split(' ')[0] : 'Open')}
          <button
            onclick={() => toggleSignup(date)}
            title={hosts.length > 0 ? hosts.join(', ') : (defaultHost ? `Defaults to ${defaultHost}` : 'No one signed up yet')}
            class="min-h-[84px] rounded-xl border flex flex-col items-center justify-center gap-0.5 px-1 py-2 text-center transition-all cursor-pointer
              {mine ? 'border-[#A8740F] bg-[#A8740F] text-white shadow-sm hover:bg-[#8F620C] hover:shadow-md hover:-translate-y-0.5'
                : hosts.length > 0 ? 'border-[#A8740F]/30 bg-[#A8740F]/5 hover:border-[#A8740F]/60 hover:bg-[#A8740F]/10 hover:shadow-md hover:-translate-y-0.5'
                : 'border-[#E7E1D4] dark:border-[#3C3326] bg-white dark:bg-[#2B251D] hover:border-[#A8740F]/60 hover:bg-[#A8740F]/5 hover:shadow-md hover:-translate-y-0.5'}"
          >
            <span class="text-[10px] font-semibold uppercase tracking-wide {mine ? 'text-white/70' : 'text-[#8A8072] dark:text-[#A89D8A]'}">{weekdayAbbr(date)}</span>
            <span class="flex items-baseline gap-1">
              <span class="text-lg font-bold leading-none {mine ? '' : 'text-[#1D1B17] dark:text-[#F3EDE2]'}">{dayNum(date)}</span>
              <span class="text-[10px] font-semibold {mine ? 'text-white/70' : 'text-[#8A8072] dark:text-[#A89D8A]'}">{monthAbbr(date)}</span>
            </span>
            <span class="text-[11px] font-medium truncate max-w-full
              {mine ? 'text-white' : hosts.length > 0 ? 'text-[#A8740F]' : 'text-[#8A8072] dark:text-[#A89D8A]'}"
            >{names}</span>
          </button>
        {/each}
      </div>
    </div>

    <div class="flex gap-1 bg-white dark:bg-[#2B251D] border border-[#E7E1D4] dark:border-[#3C3326] p-1 rounded-xl w-fit">
      {#each tabs as tab}
        <button
          onclick={() => activeTab = tab.id}
          class="px-4 py-1.5 text-sm font-medium rounded-lg transition-colors {activeTab === tab.id ? 'bg-[#A8740F] text-white shadow-sm' : 'text-[#8A8072] dark:text-[#A89D8A] hover:text-[#1D1B17] dark:hover:text-[#F3EDE2]'}"
        >
          {tab.label}
        </button>
      {/each}
    </div>

    {#if activeTab === 'history'}
    <div class="space-y-3">
      <h2 class="text-sm font-semibold text-[#8A8072] dark:text-[#A89D8A]">Past rounds ({pastQotd.length})</h2>
      {#if pastQotd.length === 0}
        <EmptyState message="No QOTD rounds yet" />
      {:else}
        <div class="max-w-3xl mx-auto rounded-2xl border border-[#E7E1D4] dark:border-[#3C3326] bg-white dark:bg-[#2B251D] shadow-sm overflow-hidden">
          <div class="flex items-center justify-center gap-1 px-4 py-3 border-b border-[#E7E1D4] dark:border-[#3C3326]">
            <button
              onclick={prevCalMonth}
              disabled={!canCalGoPrev}
              class="p-1 rounded transition-colors {canCalGoPrev ? 'hover:bg-[#A8740F]/10 text-[#A8740F]' : 'text-[#C9BFA8] cursor-default'}"
              aria-label="Previous month"
            >
              <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15 19l-7-7 7-7" /></svg>
            </button>
            <span class="text-sm font-semibold text-[#1D1B17] dark:text-[#F3EDE2] w-36 text-center">{CAL_MONTH_NAMES[calMonth - 1]} {calYear}</span>
            <button
              onclick={nextCalMonth}
              disabled={!canCalGoNext}
              class="p-1 rounded transition-colors {canCalGoNext ? 'hover:bg-[#A8740F]/10 text-[#A8740F]' : 'text-[#C9BFA8] cursor-default'}"
              aria-label="Next month"
            >
              <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 5l7 7-7 7" /></svg>
            </button>
          </div>
          <div class="grid grid-cols-7 px-3 pt-3">
            {#each CAL_WEEKDAYS as wd}
              <div class="text-center text-[11px] font-semibold text-[#A8740F] py-1">{wd}</div>
            {/each}
          </div>
          <div class="grid grid-cols-7 gap-1.5 px-3 pb-4">
            {#each calGrid as cell}
              {@const round = qotdByDate.get(cell.dateStr)}
              {@const num = round ? qotdNumber(round.title) : null}
              {@const isUpcoming = !round && upcomingDates.includes(cell.dateStr)}
              {@const upcomingHosts = isUpcoming ? hostsFor(cell.dateStr) : []}
              {@const upcomingNames = isUpcoming
                ? (upcomingHosts.length > 0 ? upcomingHosts.map(h => h.split(' ')[0]).join(', ') : (defaultHost ? defaultHost.split(' ')[0] : 'Open'))
                : null}
              <svelte:element
                this={round ? 'a' : 'div'}
                href={round ? qotdDateHref(round) : undefined}
                title={round
                  ? `${round.title}${round.host ? ' · Hosted by ' + round.host : ''}`
                  : isUpcoming
                    ? (upcomingHosts.length > 0 ? `Hosting: ${upcomingHosts.join(', ')}` : defaultHost ? `Defaults to ${defaultHost}` : 'No one signed up yet')
                    : undefined}
                class="flex flex-col items-center justify-center gap-0.5 min-h-[76px] rounded-lg text-sm transition-colors px-1 py-1.5
                  {!cell.inMonth ? 'opacity-20' : ''}
                  {round ? 'bg-[#A8740F] text-white font-semibold hover:bg-[#8F620C] cursor-pointer'
                    : isUpcoming ? 'bg-[#A8740F]/15 border border-[#A8740F]/40 text-[#A8740F] font-semibold'
                    : 'text-[#8A8072] dark:text-[#A89D8A]'}"
              >
                <span class="text-xs {round ? 'text-white/80' : isUpcoming ? 'text-[#A8740F]/70' : ''}">{cell.day}</span>
                {#if round}
                  <span class="text-sm font-bold leading-none">{num ? `#${num}` : '?'}</span>
                  {#if round.host}
                    <span class="text-[10px] font-normal text-white/90 truncate max-w-full">{round.host}</span>
                  {/if}
                {:else if isUpcoming}
                  <span class="text-[10px] font-medium truncate max-w-full">{upcomingNames}</span>
                {/if}
              </svelte:element>
            {/each}
          </div>
        </div>
      {/if}
    </div>

    {:else if activeTab === 'hosts'}
    <div class="space-y-3">
      <h2 class="text-sm font-semibold text-[#8A8072] dark:text-[#A89D8A]">Most rounds hosted</h2>
      {#if hostLeaderboard.length === 0}
        <EmptyState message="No hosts yet" />
      {:else}
        <div class="max-w-md bg-white dark:bg-[#2B251D] rounded-xl border border-[#E7E1D4] dark:border-[#3C3326] shadow-sm divide-y divide-[#E7E1D4] dark:divide-[#3C3326] overflow-hidden">
          {#each hostLeaderboard as row, i}
            <a
              href="/member/{encodeURIComponent(row.host)}"
              class="px-4 py-2.5 flex items-center justify-between hover:bg-[#A8740F]/5 transition-colors"
            >
              <div class="flex items-center gap-2.5">
                <span class="text-xs font-bold w-5 text-center {i === 0 ? 'text-[#A8740F]' : i === 1 ? 'text-[#8A8072]' : i === 2 ? 'text-[#A8740F]/60' : 'text-[#C9BFA8]'}">{i + 1}</span>
                <MemberAvatar username={row.host} size="sm" />
                <span class="text-sm font-medium text-[#1D1B17] dark:text-[#F3EDE2]">{row.host}</span>
              </div>
              <span class="text-xs font-semibold text-[#A8740F]">{row.count} round{row.count !== 1 ? 's' : ''}</span>
            </a>
          {/each}
        </div>
      {/if}
    </div>
    {/if}
  </div>
</div>
