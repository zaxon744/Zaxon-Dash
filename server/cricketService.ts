export interface LiveCricketMatch {
  id: string;
  series: string;
  matchType: string;
  title: string;
  status: string;
  venue: string;
  isLive: boolean;
  teams: Array<{
    name: string;
    shortName: string;
    score: string;
  }>;
  category: 'india-mens' | 'ipl';
  updatedAt: string;
}

const IPL_TEAMS = [
  'CSK', 'MI', 'RCB', 'KKR', 'SRH', 'RR', 'DC', 'PBKS', 'LSG', 'GT',
  'CHENNAI SUPER KINGS', 'MUMBAI INDIANS', 'ROYAL CHALLENGERS', 'KOLKATA KNIGHT RIDERS',
  'SUNRISERS HYDERABAD', 'RAJASTHAN ROYALS', 'DELHI CAPITALS', 'PUNJAB KINGS',
  'LUCKNOW SUPER GIANTS', 'GUJARAT TITANS', 'INDIAN PREMIER LEAGUE', 'IPL',
];

const WOMEN_OR_YOUTH_EXCLUDE = [
  'women', 'wpl', 'u19', 'u-19', 'under-19', 'under 19', 'india a', 'india b',
  'legends', 'masters', 'blind', 'deaf', 'emerging', 'academy', 'xi',
];

function classifyMatch(
  seriesName: string,
  title: string,
  teamNames: string[],
): 'india-mens' | 'ipl' | null {
  const combined = `${seriesName} ${title} ${teamNames.join(' ')}`.toLowerCase();

  // Strictly exclude women's, youth/U19, India A/B, and exhibition matches
  if (WOMEN_OR_YOUTH_EXCLUDE.some((term) => combined.includes(term))) {
    return null;
  }

  // IPL check
  if (
    seriesName.toLowerCase().includes('indian premier league') ||
    /\bipl\b/i.test(seriesName) ||
    /\bipl\b/i.test(title)
  ) {
    return 'ipl';
  }
  const upperCombined = combined.toUpperCase();
  const iplMatches = IPL_TEAMS.filter((t) => upperCombined.includes(t)).length;
  if (iplMatches >= 2) {
    return 'ipl';
  }

  // India Men's Senior National Team check
  const hasIndiaTeam = teamNames.some((n) => {
    const clean = n.trim().toLowerCase();
    return clean === 'india' || clean === 'ind';
  });
  const hasIndiaTitle = /\bindia\b/i.test(title) && !/\bwest indies\b/i.test(title.replace(/\bindia\b/gi, ''));
  if (hasIndiaTeam || hasIndiaTitle) {
    return 'india-mens';
  }

  return null;
}

function isLiveStatus(statusText: string, matchStarted?: boolean, matchEnded?: boolean): boolean {
  if (matchEnded === true) return false;
  if (matchStarted === true && matchEnded === false) return true;
  const s = statusText.toLowerCase();
  if (
    s.includes('won by') ||
    s.includes('match tied') ||
    s.includes('no result') ||
    s.includes('abandoned') ||
    s.includes('starts at') ||
    s.includes('not started') ||
    s.includes('preview') ||
    s.includes('drawn')
  ) {
    return false;
  }
  return (
    s.includes('need ') ||
    s.includes('trail by') ||
    s.includes('lead by') ||
    s.includes('innings break') ||
    s.includes('stumps') ||
    s.includes('tea') ||
    s.includes('lunch') ||
    s.includes('rain') ||
    s.includes('delayed') ||
    s.includes('live') ||
    s.includes('opt to') ||
    s.includes('elected to') ||
    s.includes('batting') ||
    s.includes('overs')
  );
}

let cachedResult: { timestamp: number; matches: LiveCricketMatch[]; source: string } = {
  timestamp: 0,
  matches: [],
  source: 'none',
};

const CACHE_TTL_MS = 35_000;

async function fetchFromCricApi(apiKey: string): Promise<LiveCricketMatch[]> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5000);
  try {
    const url = `https://api.cricapi.com/v1/currentMatches?apikey=${encodeURIComponent(apiKey)}&offset=0`;
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) return [];
    const data = (await res.json()) as {
      status?: string;
      data?: Array<{
        id?: string;
        name?: string;
        matchType?: string;
        status?: string;
        venue?: string;
        teams?: string[];
        teamInfo?: Array<{ name?: string; shortname?: string }>;
        score?: Array<{ r?: number; w?: number; o?: number; inning?: string }>;
        matchStarted?: boolean;
        matchEnded?: boolean;
        series_id?: string;
      }>;
    };
    if (data.status !== 'success' || !Array.isArray(data.data)) return [];

    const nowIso = new Date().toISOString();
    const matches: LiveCricketMatch[] = [];

    for (const m of data.data) {
      const teamNames = Array.isArray(m.teams) ? m.teams : [];
      const title = m.name || teamNames.join(' vs ');
      const status = m.status || '';
      const category = classifyMatch(m.matchType || '', title, teamNames);
      if (!category) continue;
      if (!isLiveStatus(status, m.matchStarted, m.matchEnded)) continue;

      const scoreMap = new Map<string, string>();
      if (Array.isArray(m.score)) {
        for (const sc of m.score) {
          if (typeof sc.r !== 'number') continue;
          const formatted = `${sc.r}/${sc.w ?? 0} (${sc.o ?? 0})`;
          const innLower = (sc.inning || '').toLowerCase();
          for (const t of teamNames) {
            if (innLower.includes(t.toLowerCase())) {
              const prev = scoreMap.get(t);
              scoreMap.set(t, prev ? `${prev} & ${formatted}` : formatted);
            }
          }
        }
      }

      const info = Array.isArray(m.teamInfo) ? m.teamInfo : [];
      matches.push({
        id: m.id || title,
        series: category === 'ipl' ? 'IPL' : 'India Men',
        matchType: (m.matchType || '').toUpperCase(),
        title,
        status,
        venue: m.venue || '',
        isLive: true,
        teams: teamNames.slice(0, 2).map((name) => {
          const matchedInfo = info.find((i) => i.name?.toLowerCase() === name.toLowerCase());
          return {
            name,
            shortName: (matchedInfo?.shortname || name.slice(0, 3)).toUpperCase(),
            score: scoreMap.get(name) || '',
          };
        }),
        category,
        updatedAt: nowIso,
      });
    }
    return matches;
  } catch {
    return [];
  } finally {
    clearTimeout(timeout);
  }
}

async function fetchFromEspnPublicFeed(): Promise<LiveCricketMatch[]> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(
      'https://hs-consumer-api.espncricinfo.com/v1/pages/matches/current?lang=en&latest=true',
      {
        signal: controller.signal,
        headers: {
          Accept: 'application/json',
          'User-Agent': 'Mozilla/5.0 (compatible; Dayboard/1.0)',
        },
      },
    );
    if (!res.ok) return [];
    const data = (await res.json()) as {
      matches?: Array<{
        objectId?: number;
        title?: string;
        format?: string;
        state?: string;
        statusText?: string;
        ground?: { name?: string };
        series?: { name?: string; alternateName?: string };
        teams?: Array<{
          team?: { name?: string; abbreviation?: string };
          score?: string;
          scoreInfo?: string;
        }>;
      }>;
    };
    if (!Array.isArray(data.matches)) return [];

    const nowIso = new Date().toISOString();
    const matches: LiveCricketMatch[] = [];

    for (const m of data.matches) {
      if (m.state !== 'LIVE') continue;
      const seriesName = m.series?.name || m.series?.alternateName || '';
      const teamList = Array.isArray(m.teams) ? m.teams : [];
      const teamNames = teamList.map((t) => t.team?.name || '').filter(Boolean);
      const title = m.title || teamNames.join(' vs ');
      const category = classifyMatch(seriesName, title, teamNames);
      if (!category) continue;

      matches.push({
        id: String(m.objectId || title),
        series: seriesName || (category === 'ipl' ? 'IPL' : 'India Men'),
        matchType: (m.format || '').toUpperCase(),
        title,
        status: m.statusText || 'Live',
        venue: m.ground?.name || '',
        isLive: true,
        teams: teamList.slice(0, 2).map((t) => {
          const scoreParts = [t.score, t.scoreInfo ? `(${t.scoreInfo})` : ''].filter(Boolean);
          return {
            name: t.team?.name || 'TBD',
            shortName: (t.team?.abbreviation || t.team?.name?.slice(0, 3) || 'TBD').toUpperCase(),
            score: scoreParts.join(' '),
          };
        }),
        category,
        updatedAt: nowIso,
      });
    }
    return matches;
  } catch {
    return [];
  } finally {
    clearTimeout(timeout);
  }
}

export async function getLiveIndiaOrIplMatches(): Promise<{
  active: boolean;
  matches: LiveCricketMatch[];
  source: string;
}> {
  const now = Date.now();
  if (now - cachedResult.timestamp < CACHE_TTL_MS) {
    return {
      active: cachedResult.matches.length > 0,
      matches: cachedResult.matches,
      source: cachedResult.source,
    };
  }

  const apiKey = process.env['CRICKET_API_KEY'];
  let matches: LiveCricketMatch[] = [];
  let source = 'none';

  if (apiKey) {
    matches = await fetchFromCricApi(apiKey);
    source = 'cricapi';
  }
  if (matches.length === 0) {
    const publicMatches = await fetchFromEspnPublicFeed();
    if (publicMatches.length > 0 || !apiKey) {
      matches = publicMatches;
      source = 'public-feed';
    }
  }

  cachedResult = { timestamp: now, matches, source };
  return {
    active: matches.length > 0,
    matches,
    source,
  };
}
