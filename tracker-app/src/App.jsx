import React, { useState, useEffect, useMemo } from 'react';
import { Cigarette, UtensilsCrossed, Wallet, Target, Briefcase, Plus, Trash2, TrendingUp, X, ChevronLeft, ChevronRight, Check, Download, AlertTriangle, Heart, Sparkles, Bell, Calendar, CalendarDays, Home as HomeIcon, StickyNote, ArrowLeftRight, Pencil } from 'lucide-react';

// ============================================
// Persistent storage helpers
// Uses browser localStorage — data lives ON YOUR PHONE.
// No servers, no Claude dependency, works fully offline.
// ============================================
const STORAGE_PREFIX = 'tracker_';
const storage = {
  async get(key) {
    try {
      const raw = localStorage.getItem(STORAGE_PREFIX + key);
      return raw ? JSON.parse(raw) : null;
    } catch { return null; }
  },
  async set(key, value) {
    try {
      localStorage.setItem(STORAGE_PREFIX + key, JSON.stringify(value));
    } catch (e) {
      console.error('storage.set failed', e);
    }
  }
};

// ============================================
// Productivity cost constants (rough but useful)
// ============================================
// Per research: a cig disrupts ~10-15 min of focus (smoke + come-down + refocus)
// A joint impairs cognitive function for ~1-2 hours
const MINS_PER_CIG = 15;
const MINS_PER_JOINT = 90;

const formatTimeLoss = (mins) => {
  if (mins === 0) return '0 mins';
  if (mins < 60) return `${mins} mins`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (m === 0) return `${h}h`;
  return `${h}h ${m}m`;
};

// ============================================
// Date helpers
// ============================================
const todayKey = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
};

const dateLabel = (key) => {
  const [y, m, d] = key.split('-').map(Number);
  const dt = new Date(y, m-1, d);
  const today = todayKey();
  if (key === today) return 'today';
  const yesterday = new Date(); yesterday.setDate(yesterday.getDate()-1);
  const yKey = `${yesterday.getFullYear()}-${String(yesterday.getMonth()+1).padStart(2,'0')}-${String(yesterday.getDate()).padStart(2,'0')}`;
  if (key === yKey) return 'yesterday';
  return dt.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' });
};

const last7Days = () => {
  const days = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date();
    d.setDate(d.getDate() - i);
    days.push(`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`);
  }
  return days;
};

// ISO-style week key: YYYY-WNN where Monday starts the week
const weekKey = (date = new Date()) => {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  // Move to nearest Thursday (ISO week date)
  d.setDate(d.getDate() + 3 - ((d.getDay() + 6) % 7));
  const week1 = new Date(d.getFullYear(), 0, 4);
  const weekNum = 1 + Math.round(((d - week1) / 86400000 - 3 + ((week1.getDay() + 6) % 7)) / 7);
  return `${d.getFullYear()}-W${String(weekNum).padStart(2, '0')}`;
};

const monthKey = (date = new Date()) => {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
};

const monthLabel = (key) => {
  const [y, m] = key.split('-').map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
};

const weekLabel = (key) => {
  // e.g. "this week (May 26 — Jun 1)" for current
  const now = new Date();
  if (key === weekKey(now)) {
    // compute Monday and Sunday of current week
    const monday = new Date(now);
    monday.setDate(now.getDate() - ((now.getDay() + 6) % 7));
    const sunday = new Date(monday);
    sunday.setDate(monday.getDate() + 6);
    const fmt = d => d.toLocaleDateString('en-IN', { month: 'short', day: 'numeric' });
    return `this week · ${fmt(monday)} – ${fmt(sunday)}`;
  }
  return `week ${key}`;
};

// Compute next occurrence date for a reminder
const reminderNextOccurrence = (reminder) => {
  const now = new Date();
  now.setHours(0, 0, 0, 0);
  if (reminder.recurrence === 'monthly') {
    const day = Math.min(reminder.dayOfMonth, 28); // safety
    let next = new Date(now.getFullYear(), now.getMonth(), day);
    if (next < now) next = new Date(now.getFullYear(), now.getMonth() + 1, day);
    return next;
  }
  if (reminder.recurrence === 'weekly') {
    const next = new Date(now);
    const diff = ((reminder.dayOfWeek - now.getDay()) + 7) % 7;
    next.setDate(now.getDate() + diff);
    return next;
  }
  if (reminder.recurrence === 'once') {
    const d = new Date(reminder.date);
    d.setHours(0, 0, 0, 0);
    return d;
  }
  return null;
};

const daysUntil = (date) => {
  if (!date) return null;
  const now = new Date();
  now.setHours(0, 0, 0, 0);
  const target = new Date(date);
  target.setHours(0, 0, 0, 0);
  return Math.round((target - now) / 86400000);
};

const daysUntilLabel = (n) => {
  if (n === null || n === undefined) return '';
  if (n < 0) return `${Math.abs(n)}d overdue`;
  if (n === 0) return 'today';
  if (n === 1) return 'tomorrow';
  if (n < 7) return `in ${n} days`;
  if (n < 30) return `in ${Math.round(n/7)} week${n>=14?'s':''}`;
  return `in ${Math.round(n/30)} month${n>=60?'s':''}`;
};

// ============================================
// Main App
// ============================================
export default function App() {
  const [tab, setTab] = useState('home');
  const [currentDate, setCurrentDate] = useState(todayKey());
  const [loaded, setLoaded] = useState(false);

  // All data, keyed by date or by record id
  const [smoking, setSmoking] = useState({});      // { 'YYYY-MM-DD': [{time, trigger, feeling}, ...] }
  const [meals, setMeals] = useState({});          // { 'YYYY-MM-DD': { entries: [], water: 0 } }
  const [expenses, setExpenses] = useState({});    // { 'YYYY-MM-DD': [{category, amount, note}, ...] }
  const [habits, setHabits] = useState({});        // { 'YYYY-MM-DD': { habit_id: bool } }
  const [habitDefs, setHabitDefs] = useState([]);  // [{id, name, emoji}]
  const [jobs, setJobs] = useState([]);            // [{id, company, role, stage, lastUpdate, note}]
  const [mood, setMood] = useState({});            // { 'YYYY-MM-DD': { score: 1-5, note: '' } }
  const [joints, setJoints] = useState({});        // { 'YYYY-MM-DD': [{time, trigger, feeling}, ...] }
  const [notes, setNotes] = useState({});          // { 'YYYY-MM-DD': [{id, time, text}] }
  const [receivables, setReceivables] = useState([]); // [{id, person, amount, direction, note, date, settled}]
  const [weeklyGoals, setWeeklyGoals] = useState({});   // { 'YYYY-WNN': [{id, text, done}] }
  const [monthlyGoals, setMonthlyGoals] = useState({}); // { 'YYYY-MM': [{id, text, done}] }
  const [reminders, setReminders] = useState([]);  // [{id, title, category, recurrence, dayOfMonth, dayOfWeek, date, note}]

  // Load on mount
  useEffect(() => {
    (async () => {
      const [s, m, e, h, hd, j, mo, wg, mg, rem, jt, nt, rc] = await Promise.all([
        storage.get('smoking'),
        storage.get('meals'),
        storage.get('expenses'),
        storage.get('habits'),
        storage.get('habitDefs'),
        storage.get('jobs'),
        storage.get('mood'),
        storage.get('weeklyGoals'),
        storage.get('monthlyGoals'),
        storage.get('reminders'),
        storage.get('joints'),
        storage.get('notes'),
        storage.get('receivables'),
      ]);
      setSmoking(s || {});
      setMeals(m || {});
      setExpenses(e || {});
      setHabits(h || {});
      setHabitDefs(hd || [
        { id: 'water', name: 'water before chai', emoji: '💧' },
        { id: 'nosmokeam', name: 'no smoke before noon', emoji: '🌅' },
        { id: 'protein', name: 'one real protein meal', emoji: '🥚' },
        { id: 'veg', name: 'one vegetable', emoji: '🥦' },
        { id: 'walk', name: '20 min walk, no phone', emoji: '🚶' },
        { id: 'sleep12', name: 'in bed before midnight', emoji: '🌙' },
        { id: 'call', name: 'called someone for no reason', emoji: '📞' },
      ]);
      setJobs(j || []);
      setMood(mo || {});
      setWeeklyGoals(wg || {});
      setMonthlyGoals(mg || {});
      setReminders(rem || []);
      setJoints(jt || {});
      setNotes(nt || {});
      setReceivables(rc || []);
      setLoaded(true);
    })();
  }, []);

  // Auto-save on change
  useEffect(() => { if (loaded) storage.set('smoking', smoking); }, [smoking, loaded]);
  useEffect(() => { if (loaded) storage.set('meals', meals); }, [meals, loaded]);
  useEffect(() => { if (loaded) storage.set('expenses', expenses); }, [expenses, loaded]);
  useEffect(() => { if (loaded) storage.set('habits', habits); }, [habits, loaded]);
  useEffect(() => { if (loaded) storage.set('habitDefs', habitDefs); }, [habitDefs, loaded]);
  useEffect(() => { if (loaded) storage.set('jobs', jobs); }, [jobs, loaded]);
  useEffect(() => { if (loaded) storage.set('mood', mood); }, [mood, loaded]);
  useEffect(() => { if (loaded) storage.set('weeklyGoals', weeklyGoals); }, [weeklyGoals, loaded]);
  useEffect(() => { if (loaded) storage.set('monthlyGoals', monthlyGoals); }, [monthlyGoals, loaded]);
  useEffect(() => { if (loaded) storage.set('reminders', reminders); }, [reminders, loaded]);
  useEffect(() => { if (loaded) storage.set('joints', joints); }, [joints, loaded]);
  useEffect(() => { if (loaded) storage.set('notes', notes); }, [notes, loaded]);
  useEffect(() => { if (loaded) storage.set('receivables', receivables); }, [receivables, loaded]);

  if (!loaded) {
    return (
      <div style={{ minHeight: '100vh', background: '#FBF3E2', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <div style={{ fontFamily: 'Georgia, serif', fontStyle: 'italic', color: '#8B6F47' }}>loading...</div>
      </div>
    );
  }

  return (
    <div style={{
      minHeight: '100vh',
      background: '#FBF3E2',
      fontFamily: '"Inter", "Helvetica Neue", system-ui, sans-serif',
      color: '#3A2820',
      maxWidth: 480,
      margin: '0 auto',
      paddingBottom: 90,
      position: 'relative',
    }}>
      <Header tab={tab} currentDate={currentDate} setCurrentDate={setCurrentDate} />

      <main style={{ padding: '0 18px' }}>
        {tab === 'home' && <Home
          currentDate={currentDate}
          smoking={smoking} meals={meals} expenses={expenses} habits={habits} habitDefs={habitDefs} jobs={jobs}
          mood={mood} setMood={setMood}
          reminders={reminders}
          weeklyGoals={weeklyGoals} monthlyGoals={monthlyGoals}
          joints={joints}
          setTab={setTab}
        />}
        {tab === 'smoke' && <SmokingTab
          currentDate={currentDate}
          smoking={smoking} setSmoking={setSmoking}
          joints={joints} setJoints={setJoints}
        />}
        {tab === 'meals' && <MealsTab
          currentDate={currentDate}
          meals={meals} setMeals={setMeals}
        />}
        {tab === 'money' && <ExpensesTab
          currentDate={currentDate}
          expenses={expenses} setExpenses={setExpenses}
        />}
        {tab === 'habits' && <PlansTab
          currentDate={currentDate}
          habits={habits} setHabits={setHabits}
          habitDefs={habitDefs} setHabitDefs={setHabitDefs}
          weeklyGoals={weeklyGoals} setWeeklyGoals={setWeeklyGoals}
          monthlyGoals={monthlyGoals} setMonthlyGoals={setMonthlyGoals}
          reminders={reminders} setReminders={setReminders}
        />}
        {tab === 'jobs' && <JobsTab jobs={jobs} setJobs={setJobs} />}
        {tab === 'notes' && <NotesTab notes={notes} setNotes={setNotes} />}
        {tab === 'owed' && <ReceivablesTab receivables={receivables} setReceivables={setReceivables} />}
      </main>

      <BottomNav tab={tab} setTab={setTab} />
    </div>
  );
}

// ============================================
// Header
// ============================================
function Header({ tab, currentDate, setCurrentDate }) {
  const titles = {
    home: 'today',
    smoke: 'smoking',
    meals: 'meals',
    money: 'expenses',
    habits: 'plans',
    jobs: 'job tracker',
    notes: 'notes',
    owed: 'owed & owing',
  };
  const showDateNav = ['smoke', 'meals', 'money', 'notes'].includes(tab);
  return (
    <header style={{ padding: '24px 18px 16px', position: 'sticky', top: 0, background: '#FBF3E2', zIndex: 10 }}>
      <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between' }}>
        <h1 style={{
          fontFamily: 'Georgia, serif',
          fontStyle: 'italic',
          fontWeight: 400,
          fontSize: 30,
          margin: 0,
          color: '#3A2820',
        }}>{titles[tab]}</h1>
        <div style={{ fontFamily: 'Georgia, serif', fontStyle: 'italic', fontSize: 13, color: '#8B6F47' }}>
          {showDateNav ? dateLabel(currentDate) : new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' })}
        </div>
      </div>
      {showDateNav && <DateNav currentDate={currentDate} setCurrentDate={setCurrentDate} />}
    </header>
  );
}

function DateNav({ currentDate, setCurrentDate }) {
  const days = last7Days();
  return (
    <div style={{ display: 'flex', gap: 6, marginTop: 12, overflowX: 'auto', paddingBottom: 4 }}>
      {days.map(d => {
        const [, , day] = d.split('-');
        const dt = new Date(d.split('-')[0], parseInt(d.split('-')[1])-1, parseInt(d.split('-')[2]));
        const wd = dt.toLocaleDateString('en-IN', { weekday: 'short' }).slice(0,2);
        const active = d === currentDate;
        return (
          <button key={d} onClick={() => setCurrentDate(d)}
            style={{
              background: active ? '#C0432E' : 'rgba(255,255,255,0.5)',
              color: active ? '#FBF3E2' : '#3A2820',
              border: `1.5px solid ${active ? '#C0432E' : 'rgba(58, 40, 32, 0.15)'}`,
              borderRadius: 12,
              padding: '8px 10px',
              minWidth: 44,
              cursor: 'pointer',
              fontFamily: 'inherit',
              fontSize: 11,
              fontWeight: 500,
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: 2,
            }}>
            <span style={{ fontSize: 10, opacity: 0.8 }}>{wd}</span>
            <span style={{ fontSize: 15, fontWeight: 700 }}>{parseInt(day)}</span>
          </button>
        );
      })}
    </div>
  );
}

// ============================================
// HOME
// ============================================
function Home({ currentDate, smoking, meals, expenses, habits, habitDefs, jobs, mood, setMood, reminders, weeklyGoals, monthlyGoals, joints, setTab }) {
  const today = todayKey();
  const todaySmoke = (smoking[today] || []).length;
  const todayJoints = (joints[today] || []).length;
  const todayMeals = (meals[today]?.entries || []).length;
  const todayWater = meals[today]?.water || 0;
  const todayExpenses = (expenses[today] || []).reduce((s,e) => s + e.amount, 0);
  const todayHabits = habits[today] || {};
  const habitsDone = habitDefs.filter(h => todayHabits[h.id]).length;
  const activeJobs = jobs.filter(j => !['rejected','withdrawn','accepted'].includes(j.stage)).length;
  const todayMood = mood[today];

  // Productivity cost
  const todayCigMins = todaySmoke * MINS_PER_CIG;
  const todayJointMins = todayJoints * MINS_PER_JOINT;
  const todayTotalMins = todayCigMins + todayJointMins;

  // Week totals
  const weekCigs = last7Days().reduce((s, d) => s + (smoking[d] || []).length, 0);
  const weekJoints = last7Days().reduce((s, d) => s + (joints[d] || []).length, 0);
  const weekTotalMins = weekCigs * MINS_PER_CIG + weekJoints * MINS_PER_JOINT;

  // Upcoming reminders (next 14 days, sorted)
  const upcoming = useMemo(() => {
    const enriched = (reminders || [])
      .map(r => {
        const next = reminderNextOccurrence(r);
        return { ...r, _next: next, _daysLeft: daysUntil(next) };
      })
      .filter(r => r._daysLeft !== null && r._daysLeft >= -1 && r._daysLeft <= 30) // ignore far-future + 1d past
      .sort((a, b) => a._daysLeft - b._daysLeft);
    return enriched.slice(0, 3);
  }, [reminders]);

  // Weekly + monthly goal summary
  const thisWeekGoals = weeklyGoals[weekKey()] || [];
  const thisMonthGoals = monthlyGoals[monthKey()] || [];
  const wgDone = thisWeekGoals.filter(g => g.done).length;
  const mgDone = thisMonthGoals.filter(g => g.done).length;

  const [showWeekly, setShowWeekly] = useState(false);

  // 7-day smoke trend
  const days = last7Days();
  const smokeData = days.map(d => ({ d, count: (smoking[d] || []).length }));
  const maxSmoke = Math.max(...smokeData.map(x => x.count), 5);

  // Danger zone calc: avg smoking over previous 7-13 day baseline window vs last 7 days
  const dangerAlert = useMemo(() => {
    const past7 = last7().slice(0, 7).map(d => (smoking[d] || []).length);
    const baselineRange = pastDays(14, 7); // days 7-13 ago
    const baseline = baselineRange.map(d => (smoking[d] || []).length);
    const baselineHasData = baseline.some(x => x > 0);
    if (!baselineHasData) return null;
    const avgRecent = past7.reduce((s,x) => s+x, 0) / 7;
    const avgBaseline = baseline.reduce((s,x) => s+x, 0) / 7;
    if (avgBaseline === 0) return null;
    const pctIncrease = ((avgRecent - avgBaseline) / avgBaseline) * 100;
    if (pctIncrease >= 50) {
      return { avgRecent: avgRecent.toFixed(1), avgBaseline: avgBaseline.toFixed(1), pct: Math.round(pctIncrease) };
    }
    return null;
  }, [smoking]);

  // Sunday weekly summary
  const isSunday = new Date().getDay() === 0;

  const setMoodScore = (score) => {
    setMood({ ...mood, [today]: { ...(todayMood || {}), score } });
  };

  const exportCSV = () => {
    const csvParts = [];

    // Smoking
    csvParts.push('=== SMOKING ===');
    csvParts.push('date,time,trigger,feeling');
    Object.entries(smoking).forEach(([date, entries]) => {
      entries.forEach(e => csvParts.push(`${date},${e.time},${e.trigger},${e.feeling}`));
    });

    // Meals
    csvParts.push('\n=== MEALS ===');
    csvParts.push('date,what,cost,tags,water_glasses');
    Object.entries(meals).forEach(([date, day]) => {
      (day.entries || []).forEach(e => {
        csvParts.push(`${date},"${e.what}",${e.cost || 0},"${(e.tags || []).join('|')}",${day.water || 0}`);
      });
    });

    // Expenses
    csvParts.push('\n=== EXPENSES ===');
    csvParts.push('date,category,amount,note');
    Object.entries(expenses).forEach(([date, entries]) => {
      entries.forEach(e => csvParts.push(`${date},${e.category},${e.amount},"${(e.note || '').replace(/"/g,'""')}"`));
    });

    // Habits
    csvParts.push('\n=== HABITS ===');
    const habitNames = habitDefs.map(h => h.name);
    csvParts.push('date,' + habitNames.map(n => `"${n}"`).join(','));
    Object.entries(habits).forEach(([date, day]) => {
      const row = [date, ...habitDefs.map(h => day[h.id] ? 'yes' : 'no')];
      csvParts.push(row.join(','));
    });

    // Jobs
    csvParts.push('\n=== JOBS ===');
    csvParts.push('company,role,stage,last_update,note');
    jobs.forEach(j => csvParts.push(`"${j.company}","${j.role}",${j.stage},${j.lastUpdate},"${(j.note || '').replace(/"/g,'""')}"`));

    // Mood
    csvParts.push('\n=== MOOD ===');
    csvParts.push('date,score');
    Object.entries(mood).forEach(([date, m]) => csvParts.push(`${date},${m.score || ''}`));

    const csv = csvParts.join('\n');
    const blob = new Blob([csv], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `tracker_export_${today}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  if (showWeekly) {
    return <WeeklySummary
      smoking={smoking} meals={meals} expenses={expenses}
      habits={habits} habitDefs={habitDefs} mood={mood}
      onClose={() => setShowWeekly(false)}
    />;
  }

  return (
    <div>
      {/* Danger zone alert */}
      {dangerAlert && (
        <div style={{
          background: 'rgba(192, 67, 46, 0.12)',
          border: '1.5px solid #C0432E',
          borderRadius: 14,
          padding: 14,
          marginTop: 6,
          marginBottom: 14,
          display: 'flex',
          gap: 12,
          alignItems: 'flex-start',
        }}>
          <AlertTriangle size={20} color="#C0432E" style={{ flexShrink: 0, marginTop: 2 }} />
          <div>
            <div style={{ fontFamily: 'Georgia, serif', fontStyle: 'italic', fontSize: 14, color: '#3A2820', fontWeight: 600 }}>
              your smoking is up {dangerAlert.pct}% this week.
            </div>
            <div style={{ fontSize: 12, color: '#8B6F47', marginTop: 4, lineHeight: 1.5 }}>
              avg now: {dangerAlert.avgRecent}/day · baseline: {dangerAlert.avgBaseline}/day. <br/>
              not a judgment. just a flag. something's heavier than usual — what is it?
            </div>
          </div>
        </div>
      )}

      <div style={{
        background: 'linear-gradient(135deg, #E8A878 0%, #F0D58A 100%)',
        borderRadius: 20,
        padding: 18,
        marginTop: 6,
        marginBottom: 14,
        color: '#3A2820',
        border: '1.5px solid rgba(58, 40, 32, 0.1)',
      }}>
        <div style={{ fontFamily: 'Georgia, serif', fontStyle: 'italic', fontSize: 14, opacity: 0.75 }}>
          one day at a time, V.
        </div>
        <div style={{ fontFamily: 'Georgia, serif', fontStyle: 'italic', fontSize: 22, marginTop: 8, lineHeight: 1.3 }}>
          {todaySmoke === 0 ? 'no cigs today. that\'s the streak.' :
           todaySmoke <= 2 ? `${todaySmoke} cig${todaySmoke>1?'s':''} so far — gentle day.` :
           todaySmoke <= 5 ? `${todaySmoke} cigs — notice the triggers, no judgment.` :
           `${todaySmoke} cigs — heavy day. drink water, sleep early.`}
        </div>
      </div>

      {/* Upcoming reminders */}
      {upcoming.length > 0 && (
        <div style={{ marginBottom: 18 }}>
          <SectionTitle>coming up</SectionTitle>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {upcoming.map(r => {
              const isOverdue = r._daysLeft < 0;
              const isTodayOrTomorrow = r._daysLeft === 0 || r._daysLeft === 1;
              const cat = REMINDER_CATEGORIES.find(c => c.id === r.category) || REMINDER_CATEGORIES[2];
              return (
                <div key={r.id} onClick={() => setTab('habits')} style={{
                  background: isOverdue
                    ? 'rgba(192, 67, 46, 0.12)'
                    : isTodayOrTomorrow
                      ? 'rgba(232, 168, 120, 0.18)'
                      : 'rgba(255,255,255,0.6)',
                  borderRadius: 12,
                  padding: '12px 14px',
                  border: `1.5px solid ${isOverdue ? '#C0432E' : isTodayOrTomorrow ? '#E8A878' : 'rgba(58, 40, 32, 0.08)'}`,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 12,
                  cursor: 'pointer',
                }}>
                  <div style={{ fontSize: 22 }}>{cat.emoji}</div>
                  <div style={{ flex: 1 }}>
                    <div style={{ fontSize: 13, color: '#3A2820', fontWeight: 600 }}>{r.title}</div>
                    <div style={{ fontSize: 11, color: '#8B6F47', marginTop: 2, fontStyle: 'italic' }}>
                      {cat.label} · {daysUntilLabel(r._daysLeft)}
                    </div>
                  </div>
                  <div style={{
                    fontFamily: 'Georgia, serif',
                    fontStyle: 'italic',
                    fontSize: 18,
                    fontWeight: 600,
                    color: isOverdue ? '#C0432E' : isTodayOrTomorrow ? '#E8A878' : '#8B6F47',
                  }}>
                    {r._next.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Mood slider */}
      <div style={{
        background: 'rgba(255,255,255,0.6)',
        borderRadius: 16,
        padding: 16,
        marginBottom: 18,
        border: '1.5px solid rgba(58, 40, 32, 0.08)',
      }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
          <div style={{ fontFamily: 'Georgia, serif', fontStyle: 'italic', fontSize: 14, color: '#8B6F47' }}>
            how are you, right now?
          </div>
          {todayMood?.score && (
            <div style={{ fontSize: 11, color: '#8B6F47' }}>tap to change</div>
          )}
        </div>
        <div style={{ display: 'flex', gap: 6, justifyContent: 'space-between' }}>
          {[
            { score: 1, emoji: '🌧️', label: 'awful' },
            { score: 2, emoji: '☁️', label: 'low' },
            { score: 3, emoji: '🌤️', label: 'okay' },
            { score: 4, emoji: '☀️', label: 'good' },
            { score: 5, emoji: '✨', label: 'great' },
          ].map(m => {
            const selected = todayMood?.score === m.score;
            return (
              <button key={m.score} onClick={() => setMoodScore(m.score)} style={{
                flex: 1,
                padding: '12px 6px',
                background: selected ? '#3A2820' : 'rgba(255,255,255,0.5)',
                color: selected ? '#FBF3E2' : '#3A2820',
                border: `1.5px solid ${selected ? '#3A2820' : 'rgba(58, 40, 32, 0.12)'}`,
                borderRadius: 12,
                fontFamily: 'inherit',
                fontSize: 10,
                cursor: 'pointer',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: 4,
                transition: 'all 0.15s',
              }}>
                <div style={{ fontSize: 22 }}>{m.emoji}</div>
                <div style={{ fontStyle: 'italic' }}>{m.label}</div>
              </button>
            );
          })}
        </div>
      </div>

      <SectionTitle>today at a glance</SectionTitle>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginBottom: 18 }}>
        <StatCard label="cigs today" value={todaySmoke} suffix={todaySmoke === 1 ? 'stick' : 'sticks'} color="#C0432E" onClick={() => setTab('smoke')} />
        <StatCard label="meals logged" value={todayMeals} suffix={`+ ${todayWater} glasses`} color="#5B8266" onClick={() => setTab('meals')} />
        <StatCard label="spent today" value={`₹${todayExpenses.toLocaleString('en-IN')}`} color="#7D5BA6" onClick={() => setTab('money')} />
        <StatCard label="habits hit" value={`${habitsDone}/${habitDefs.length}`} color="#E8A878" onClick={() => setTab('habits')} />
      </div>

      {(thisWeekGoals.length > 0 || thisMonthGoals.length > 0) && (
        <>
          <SectionTitle>longer-horizon plans</SectionTitle>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginBottom: 18 }}>
            <StatCard
              label="this week"
              value={`${wgDone}/${thisWeekGoals.length}`}
              suffix={thisWeekGoals.length === 0 ? 'set some goals' : 'done'}
              color="#3D5A80"
              onClick={() => setTab('habits')}
            />
            <StatCard
              label="this month"
              value={`${mgDone}/${thisMonthGoals.length}`}
              suffix={thisMonthGoals.length === 0 ? 'set some goals' : 'done'}
              color="#7D5BA6"
              onClick={() => setTab('habits')}
            />
          </div>
        </>
      )}

      <SectionTitle>this week, smoking</SectionTitle>
      <div style={{
        background: 'rgba(255,255,255,0.6)',
        borderRadius: 16,
        padding: 16,
        marginBottom: 18,
        border: '1.5px solid rgba(58, 40, 32, 0.08)',
      }}>
        <div style={{ display: 'flex', alignItems: 'flex-end', gap: 6, height: 80, marginBottom: 8 }}>
          {smokeData.map((x, i) => {
            const isToday = x.d === today;
            const h = x.count === 0 ? 4 : (x.count / maxSmoke) * 70;
            const [, , day] = x.d.split('-');
            return (
              <div key={x.d} style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4 }}>
                <div style={{ fontSize: 10, color: '#8B6F47', fontWeight: 600 }}>{x.count}</div>
                <div style={{
                  width: '100%',
                  height: h,
                  background: x.count === 0 ? '#5B8266' : x.count <= 3 ? '#E8A878' : '#C0432E',
                  borderRadius: 4,
                  opacity: isToday ? 1 : 0.7,
                  transition: 'all 0.3s',
                }} />
                <div style={{ fontSize: 10, color: '#8B6F47', fontWeight: isToday ? 700 : 400 }}>{parseInt(day)}</div>
              </div>
            );
          })}
        </div>
        <div style={{ fontFamily: 'Georgia, serif', fontStyle: 'italic', fontSize: 12, color: '#8B6F47', textAlign: 'center', marginTop: 4 }}>
          green = clean day · soft = light · red = heavy
        </div>
      </div>

      {(todayTotalMins > 0 || weekTotalMins > 0) && (
        <>
          <SectionTitle>what it's costing you</SectionTitle>
          <div style={{
            background: 'rgba(255,255,255,0.6)',
            borderRadius: 16,
            padding: 16,
            marginBottom: 18,
            border: '1.5px solid rgba(58, 40, 32, 0.08)',
          }}>
            <div style={{
              display: 'grid',
              gridTemplateColumns: '1fr 1fr',
              gap: 14,
              marginBottom: 12,
            }}>
              <div>
                <div style={{ fontSize: 10, color: '#8B6F47', fontWeight: 600, marginBottom: 4, letterSpacing: 0.3 }}>FROM CIGS</div>
                <div style={{
                  fontFamily: 'Georgia, serif', fontStyle: 'italic',
                  fontSize: 22, color: '#C0432E', lineHeight: 1, fontWeight: 400,
                }}>
                  {todayCigMins} <span style={{ fontSize: 13, color: '#8B6F47' }}>mins today</span>
                </div>
                <div style={{ fontSize: 11, color: '#8B6F47', marginTop: 4 }}>
                  {todaySmoke} × 15 mins each
                </div>
              </div>
              <div>
                <div style={{ fontSize: 10, color: '#8B6F47', fontWeight: 600, marginBottom: 4, letterSpacing: 0.3 }}>FROM JOINTS</div>
                <div style={{
                  fontFamily: 'Georgia, serif', fontStyle: 'italic',
                  fontSize: 22, color: '#5B8266', lineHeight: 1, fontWeight: 400,
                }}>
                  {formatTimeLoss(todayJointMins)} <span style={{ fontSize: 13, color: '#8B6F47' }}>today</span>
                </div>
                <div style={{ fontSize: 11, color: '#8B6F47', marginTop: 4 }}>
                  {todayJoints} × 90 mins each
                </div>
              </div>
            </div>
            <div style={{
              borderTop: '1px solid rgba(58, 40, 32, 0.08)',
              paddingTop: 12,
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
            }}>
              <div style={{ fontFamily: 'Georgia, serif', fontStyle: 'italic', fontSize: 13, color: '#8B6F47' }}>
                total focus lost today
              </div>
              <div style={{ fontFamily: 'Georgia, serif', fontStyle: 'italic', fontSize: 20, color: '#3A2820', fontWeight: 500 }}>
                {formatTimeLoss(todayTotalMins)}
              </div>
            </div>
            <div style={{
              fontSize: 11,
              color: '#8B6F47',
              marginTop: 8,
              fontStyle: 'italic',
              lineHeight: 1.5,
            }}>
              this week: <strong style={{ color: '#3A2820' }}>{formatTimeLoss(weekTotalMins)}</strong> — that's the lecture time you've already paid for.
            </div>
          </div>
        </>
      )}

      {/* Weekly summary card — extra prominent on Sundays */}
      <div onClick={() => setShowWeekly(true)} style={{
        background: isSunday
          ? 'linear-gradient(135deg, #5B8266 0%, #8AB07A 100%)'
          : 'rgba(255,255,255,0.6)',
        borderRadius: 16,
        padding: 16,
        marginBottom: 14,
        border: `1.5px solid ${isSunday ? 'transparent' : 'rgba(58, 40, 32, 0.08)'}`,
        cursor: 'pointer',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
      }}>
        <div>
          <div style={{
            fontFamily: 'Georgia, serif', fontStyle: 'italic', fontSize: 17,
            color: isSunday ? '#FBF3E2' : '#3A2820',
          }}>
            {isSunday ? 'sunday review — open the week →' : 'weekly summary'}
          </div>
          <div style={{ fontSize: 11, color: isSunday ? 'rgba(251,243,226,0.85)' : '#8B6F47', marginTop: 3 }}>
            {isSunday ? 'how did the week land?' : 'see the last 7 days'}
          </div>
        </div>
        <Sparkles size={22} color={isSunday ? '#FBF3E2' : '#7D5BA6'} />
      </div>

      <SectionTitle>jobs in motion</SectionTitle>
      <div onClick={() => setTab('jobs')} style={{
        background: 'rgba(255,255,255,0.6)',
        borderRadius: 16,
        padding: 18,
        marginBottom: 12,
        border: '1.5px solid rgba(58, 40, 32, 0.08)',
        cursor: 'pointer',
      }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div>
            <div style={{ fontFamily: 'Georgia, serif', fontStyle: 'italic', fontSize: 28, color: '#3A2820' }}>
              {activeJobs} <span style={{ fontSize: 14, color: '#8B6F47' }}>active</span>
            </div>
            <div style={{ fontSize: 12, color: '#8B6F47', marginTop: 4 }}>
              {jobs.length === 0 ? 'no applications yet — add your first' : `${jobs.length} total in tracker`}
            </div>
          </div>
          <Briefcase size={32} color="#7D5BA6" />
        </div>
      </div>

      {/* Export button */}
      <button onClick={exportCSV} style={{
        width: '100%',
        padding: 14,
        marginTop: 18,
        background: 'transparent',
        color: '#8B6F47',
        border: '1.5px dashed rgba(58, 40, 32, 0.25)',
        borderRadius: 12,
        fontSize: 13,
        fontFamily: 'inherit',
        cursor: 'pointer',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 8,
      }}>
        <Download size={15} /> export all data as csv
      </button>

      <div style={{ marginTop: 16, padding: '14px 16px', background: 'rgba(192, 67, 46, 0.08)', borderRadius: 12, borderLeft: '3px solid #C0432E' }}>
        <div style={{ fontFamily: 'Georgia, serif', fontStyle: 'italic', fontSize: 13, color: '#3A2820', lineHeight: 1.5 }}>
          you don't have to be perfect to track. messy data is still data. just log what happened, even when it wasn't pretty.
        </div>
      </div>
    </div>
  );
}

// helpers used by Home (defined inline to avoid touching the rest of the file)
function last7() {
  const days = [];
  for (let i = 0; i < 7; i++) {
    const d = new Date();
    d.setDate(d.getDate() - i);
    days.push(`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`);
  }
  return days;
}

function pastDays(start, count) {
  const days = [];
  for (let i = start; i < start + count; i++) {
    const d = new Date();
    d.setDate(d.getDate() - i);
    days.push(`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`);
  }
  return days;
}

// ============================================
// WEEKLY SUMMARY
// ============================================
function WeeklySummary({ smoking, meals, expenses, habits, habitDefs, mood, onClose }) {
  const days = last7Days();
  const totalSmoke = days.reduce((s, d) => s + (smoking[d] || []).length, 0);
  const cleanDays = days.filter(d => (smoking[d] || []).length === 0).length;
  const totalSpend = days.reduce((s, d) => s + (expenses[d] || []).reduce((a,b) => a + b.amount, 0), 0);
  const totalMeals = days.reduce((s, d) => s + (meals[d]?.entries || []).length, 0);
  const totalWater = days.reduce((s, d) => s + (meals[d]?.water || 0), 0);
  const habitHits = days.reduce((s, d) => s + habitDefs.filter(h => (habits[d] || {})[h.id]).length, 0);
  const habitTotal = days.length * habitDefs.length;
  const moodScores = days.map(d => mood[d]?.score).filter(Boolean);
  const avgMood = moodScores.length ? (moodScores.reduce((s,x) => s+x, 0) / moodScores.length).toFixed(1) : null;

  // Top trigger of the week
  const allTriggers = days.flatMap(d => (smoking[d] || [])).reduce((m, e) => {
    m[e.trigger] = (m[e.trigger] || 0) + 1;
    return m;
  }, {});
  const topTrigger = Object.entries(allTriggers).sort((a,b) => b[1]-a[1])[0];

  // Top expense category
  const allExpenses = days.flatMap(d => (expenses[d] || [])).reduce((m, e) => {
    m[e.category] = (m[e.category] || 0) + e.amount;
    return m;
  }, {});
  const topExpense = Object.entries(allExpenses).sort((a,b) => b[1]-a[1])[0];
  const topExpenseLabel = topExpense ? (EXPENSE_CATS.find(c => c.id === topExpense[0])?.label || topExpense[0]) : null;

  // Note interpretation
  const observations = [];
  if (cleanDays >= 3) observations.push(`${cleanDays} clean days. that's not nothing.`);
  if (cleanDays === 0 && totalSmoke > 0) observations.push(`zero clean days. every day had at least one. notice that.`);
  if (totalWater >= 35) observations.push(`${totalWater} glasses of water — body got fed.`);
  if (totalWater < 14 && totalWater > 0) observations.push(`only ${totalWater} glasses water this week. that's the easiest fix.`);
  if (avgMood && parseFloat(avgMood) >= 4) observations.push(`mood averaged ${avgMood}/5 — a good week, even with the rough days.`);
  if (avgMood && parseFloat(avgMood) <= 2.5) observations.push(`mood averaged ${avgMood}/5. it's been hard. that's just true.`);
  if (habitTotal > 0 && habitHits / habitTotal >= 0.6) observations.push(`hit ${Math.round((habitHits/habitTotal)*100)}% of your goals. that's real movement.`);

  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 18, marginTop: 6 }}>
        <div style={{ fontFamily: 'Georgia, serif', fontStyle: 'italic', fontSize: 22, color: '#3A2820' }}>
          the week in review
        </div>
        <button onClick={onClose} style={{
          background: 'rgba(255,255,255,0.7)',
          border: '1.5px solid rgba(58, 40, 32, 0.15)',
          borderRadius: 12,
          padding: '6px 12px',
          cursor: 'pointer',
          fontFamily: 'inherit',
          fontSize: 12,
          color: '#3A2820',
        }}>← back</button>
      </div>

      <div style={{
        background: 'linear-gradient(135deg, #7D5BA6 0%, #A899C2 100%)',
        borderRadius: 20,
        padding: 20,
        marginBottom: 18,
        color: '#FBF3E2',
      }}>
        <div style={{ fontFamily: 'Georgia, serif', fontStyle: 'italic', fontSize: 12, opacity: 0.85 }}>
          {dateLabel(days[0])} → {dateLabel(days[6])}
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 18, marginTop: 14 }}>
          <div>
            <div style={{ fontFamily: 'Georgia, serif', fontStyle: 'italic', fontSize: 34, fontWeight: 400, lineHeight: 1 }}>{totalSmoke}</div>
            <div style={{ fontSize: 11, opacity: 0.85, marginTop: 4 }}>cigs · {cleanDays} clean days</div>
          </div>
          <div>
            <div style={{ fontFamily: 'Georgia, serif', fontStyle: 'italic', fontSize: 34, fontWeight: 400, lineHeight: 1 }}>₹{totalSpend.toLocaleString('en-IN')}</div>
            <div style={{ fontSize: 11, opacity: 0.85, marginTop: 4 }}>total spend</div>
          </div>
          <div>
            <div style={{ fontFamily: 'Georgia, serif', fontStyle: 'italic', fontSize: 34, fontWeight: 400, lineHeight: 1 }}>{totalMeals}</div>
            <div style={{ fontSize: 11, opacity: 0.85, marginTop: 4 }}>meals · {totalWater} glasses</div>
          </div>
          <div>
            <div style={{ fontFamily: 'Georgia, serif', fontStyle: 'italic', fontSize: 34, fontWeight: 400, lineHeight: 1 }}>{avgMood || '—'}</div>
            <div style={{ fontSize: 11, opacity: 0.85, marginTop: 4 }}>avg mood{moodScores.length ? ` · ${moodScores.length}/7 logged` : ''}</div>
          </div>
        </div>
      </div>

      {topTrigger && (
        <div style={{
          background: 'rgba(255,255,255,0.6)',
          borderRadius: 14,
          padding: 16,
          marginBottom: 12,
          border: '1.5px solid rgba(58, 40, 32, 0.08)',
        }}>
          <div style={{ fontSize: 11, color: '#8B6F47', fontWeight: 600, marginBottom: 4 }}>this week's #1 trigger</div>
          <div style={{ fontFamily: 'Georgia, serif', fontStyle: 'italic', fontSize: 22, color: '#C0432E' }}>{topTrigger[0]}</div>
          <div style={{ fontSize: 11, color: '#8B6F47', marginTop: 4 }}>{topTrigger[1]} times. worth noticing.</div>
        </div>
      )}

      {topExpenseLabel && (
        <div style={{
          background: 'rgba(255,255,255,0.6)',
          borderRadius: 14,
          padding: 16,
          marginBottom: 12,
          border: '1.5px solid rgba(58, 40, 32, 0.08)',
        }}>
          <div style={{ fontSize: 11, color: '#8B6F47', fontWeight: 600, marginBottom: 4 }}>biggest spend category</div>
          <div style={{ fontFamily: 'Georgia, serif', fontStyle: 'italic', fontSize: 22, color: '#7D5BA6' }}>
            {topExpenseLabel} · ₹{topExpense[1].toLocaleString('en-IN')}
          </div>
        </div>
      )}

      <div style={{
        background: 'rgba(255,255,255,0.6)',
        borderRadius: 14,
        padding: 16,
        marginBottom: 12,
        border: '1.5px solid rgba(58, 40, 32, 0.08)',
      }}>
        <div style={{ fontSize: 11, color: '#8B6F47', fontWeight: 600, marginBottom: 8 }}>goals this week</div>
        <div style={{ fontFamily: 'Georgia, serif', fontStyle: 'italic', fontSize: 22, color: '#5B8266' }}>
          {habitHits} / {habitTotal} <span style={{ fontSize: 13, color: '#8B6F47' }}>check-ins</span>
        </div>
        <div style={{ height: 6, background: 'rgba(58, 40, 32, 0.08)', borderRadius: 3, marginTop: 10, overflow: 'hidden' }}>
          <div style={{
            width: `${habitTotal ? (habitHits/habitTotal)*100 : 0}%`,
            height: '100%',
            background: '#5B8266',
            borderRadius: 3,
          }} />
        </div>
      </div>

      {observations.length > 0 && (
        <div style={{
          background: 'rgba(192, 67, 46, 0.08)',
          borderRadius: 14,
          padding: 16,
          marginTop: 18,
          marginBottom: 18,
          borderLeft: '3px solid #C0432E',
        }}>
          <div style={{ fontSize: 11, color: '#8B6F47', fontWeight: 600, marginBottom: 10, textTransform: 'uppercase', letterSpacing: 0.5 }}>
            what the week is saying
          </div>
          {observations.map((o, i) => (
            <div key={i} style={{
              fontFamily: 'Georgia, serif',
              fontStyle: 'italic',
              fontSize: 13,
              color: '#3A2820',
              lineHeight: 1.5,
              padding: '4px 0',
            }}>· {o}</div>
          ))}
        </div>
      )}

      <div style={{
        marginTop: 18,
        padding: '14px 16px',
        background: 'rgba(91, 130, 102, 0.1)',
        borderRadius: 12,
        borderLeft: '3px solid #5B8266',
      }}>
        <div style={{ fontFamily: 'Georgia, serif', fontStyle: 'italic', fontSize: 13, color: '#3A2820', lineHeight: 1.5 }}>
          next week is not a fresh start. it's the same life, continuing. don't load it up with resolutions. pick one thing. just one.
        </div>
      </div>
    </div>
  );
}

function SectionTitle({ children }) {
  return (
    <h2 style={{
      fontFamily: 'Georgia, serif',
      fontStyle: 'italic',
      fontWeight: 400,
      fontSize: 14,
      color: '#8B6F47',
      margin: '0 0 10px 4px',
      letterSpacing: 0.3,
    }}>{children}</h2>
  );
}

function StatCard({ label, value, suffix, color, onClick }) {
  return (
    <div onClick={onClick} style={{
      background: 'rgba(255,255,255,0.6)',
      borderRadius: 16,
      padding: 16,
      border: '1.5px solid rgba(58, 40, 32, 0.08)',
      cursor: onClick ? 'pointer' : 'default',
      transition: 'transform 0.15s',
    }}>
      <div style={{ fontSize: 11, color: '#8B6F47', fontWeight: 500, marginBottom: 6 }}>{label}</div>
      <div style={{
        fontFamily: 'Georgia, serif',
        fontStyle: 'italic',
        fontSize: 28,
        color,
        lineHeight: 1,
        fontWeight: 400,
      }}>{value}</div>
      {suffix && <div style={{ fontSize: 11, color: '#8B6F47', marginTop: 4 }}>{suffix}</div>}
    </div>
  );
}

// ============================================
// SMOKING
// ============================================
const TRIGGERS = ['stress', 'after meal', 'with friends', 'wing chat', 'work break', 'boredom', 'drinking', 'bored on phone', 'craving', 'other'];
const JOINT_TRIGGERS = ['sesh', 'with friends', 'alone', 'wind-down', 'music', 'after work', 'anxiety', 'boredom', 'craving', 'other'];
const FEELINGS = ['relief', 'fine', 'guilty', 'sick', 'numb', 'nothing'];

function SmokingTab({ currentDate, smoking, setSmoking, joints, setJoints }) {
  const [showForm, setShowForm] = useState(false);
  const [showJointForm, setShowJointForm] = useState(false);
  const entries = smoking[currentDate] || [];
  const jointEntries = joints[currentDate] || [];

  const cigMins = entries.length * MINS_PER_CIG;
  const jointMins = jointEntries.length * MINS_PER_JOINT;
  const totalMins = cigMins + jointMins;

  const addEntry = (trigger, feeling) => {
    const now = new Date();
    const time = `${String(now.getHours()).padStart(2,'0')}:${String(now.getMinutes()).padStart(2,'0')}`;
    const entry = { id: Date.now(), time, trigger, feeling };
    setSmoking({ ...smoking, [currentDate]: [...entries, entry] });
    setShowForm(false);
  };

  const deleteEntry = (id) => {
    setSmoking({ ...smoking, [currentDate]: entries.filter(e => e.id !== id) });
  };

  const addJoint = (trigger, feeling) => {
    const now = new Date();
    const time = `${String(now.getHours()).padStart(2,'0')}:${String(now.getMinutes()).padStart(2,'0')}`;
    const entry = { id: Date.now(), time, trigger, feeling };
    setJoints({ ...joints, [currentDate]: [...jointEntries, entry] });
    setShowJointForm(false);
  };

  const deleteJoint = (id) => {
    setJoints({ ...joints, [currentDate]: jointEntries.filter(e => e.id !== id) });
  };

  const isToday = currentDate === todayKey();

  return (
    <div>
      {/* Productivity cost hero */}
      <div style={{
        background: totalMins === 0
          ? 'linear-gradient(135deg, #5B8266 0%, #8AB07A 100%)'
          : totalMins < 60
            ? 'linear-gradient(135deg, #E8A878 0%, #F0D58A 100%)'
            : 'linear-gradient(135deg, #C0432E 0%, #E8A878 100%)',
        borderRadius: 20,
        padding: 20,
        marginTop: 6,
        marginBottom: 14,
        color: totalMins === 0 ? '#FBF3E2' : '#3A2820',
        border: '1.5px solid rgba(58, 40, 32, 0.1)',
      }}>
        <div style={{ fontFamily: 'Georgia, serif', fontStyle: 'italic', fontSize: 13, opacity: 0.85, textAlign: 'center' }}>
          focus lost {dateLabel(currentDate)}
        </div>
        <div style={{ fontFamily: 'Georgia, serif', fontStyle: 'italic', fontSize: 44, lineHeight: 1, margin: '8px 0', fontWeight: 400, textAlign: 'center' }}>
          {totalMins === 0 ? 'zero' : formatTimeLoss(totalMins)}
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-around', marginTop: 14, gap: 14 }}>
          <div style={{ textAlign: 'center', flex: 1 }}>
            <div style={{ fontSize: 11, opacity: 0.75 }}>cigs</div>
            <div style={{ fontFamily: 'Georgia, serif', fontStyle: 'italic', fontSize: 17, fontWeight: 500 }}>
              {entries.length} <span style={{ fontSize: 11, opacity: 0.75 }}>· {cigMins}m</span>
            </div>
          </div>
          <div style={{ width: 1, background: 'rgba(58, 40, 32, 0.15)' }} />
          <div style={{ textAlign: 'center', flex: 1 }}>
            <div style={{ fontSize: 11, opacity: 0.75 }}>joints</div>
            <div style={{ fontFamily: 'Georgia, serif', fontStyle: 'italic', fontSize: 17, fontWeight: 500 }}>
              {jointEntries.length} <span style={{ fontSize: 11, opacity: 0.75 }}>· {formatTimeLoss(jointMins)}</span>
            </div>
          </div>
        </div>
      </div>

      {/* ============ CIGARETTES SECTION ============ */}
      <div style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        marginTop: 6,
        marginBottom: 10,
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <Cigarette size={18} color="#C0432E" />
          <h2 style={{
            fontFamily: 'Georgia, serif',
            fontStyle: 'italic',
            fontWeight: 400,
            fontSize: 18,
            color: '#3A2820',
            margin: 0,
          }}>cigarettes</h2>
        </div>
        <div style={{ fontSize: 11, color: '#8B6F47', fontStyle: 'italic' }}>
          {entries.length} · {cigMins} mins
        </div>
      </div>

      {isToday && (
        <button onClick={() => setShowForm(true)} style={{
          width: '100%',
          padding: 14,
          background: '#3A2820',
          color: '#FBF3E2',
          border: 'none',
          borderRadius: 14,
          fontSize: 14,
          fontWeight: 500,
          fontFamily: 'inherit',
          cursor: 'pointer',
          marginBottom: 14,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 8,
        }}>
          <Cigarette size={16} /> log a cig
        </button>
      )}

      {showForm && <SubstanceForm onSave={addEntry} onCancel={() => setShowForm(false)} triggers={TRIGGERS} accent="#C0432E" label="what triggered this one?" />}

      {entries.length === 0 ? (
        <div style={{
          padding: 24,
          textAlign: 'center',
          fontFamily: 'Georgia, serif',
          fontStyle: 'italic',
          color: '#8B6F47',
          background: 'rgba(255,255,255,0.4)',
          borderRadius: 14,
          fontSize: 12,
          marginBottom: 24,
        }}>
          {isToday ? "no cigs logged yet today" : "nothing logged this day."}
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginBottom: 24 }}>
          {entries.slice().sort((a,b) => b.time.localeCompare(a.time)).map(e => (
            <div key={e.id} style={{
              background: 'rgba(255,255,255,0.6)',
              borderRadius: 12,
              padding: '10px 14px',
              border: '1.5px solid rgba(58, 40, 32, 0.08)',
              borderLeft: '3px solid #C0432E',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 10,
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 12, flex: 1 }}>
                <div style={{
                  fontFamily: 'Georgia, serif',
                  fontStyle: 'italic',
                  fontSize: 15,
                  color: '#C0432E',
                  fontWeight: 600,
                  minWidth: 44,
                }}>{e.time}</div>
                <div style={{ flex: 1 }}>
                  <div style={{ fontSize: 12, color: '#3A2820', fontWeight: 500 }}>{e.trigger}</div>
                  <div style={{ fontSize: 10, color: '#8B6F47', fontStyle: 'italic', marginTop: 1 }}>felt: {e.feeling}</div>
                </div>
              </div>
              <button onClick={() => deleteEntry(e.id)} style={{ background: 'none', border: 'none', color: '#8B6F47', cursor: 'pointer', padding: 4 }}>
                <Trash2 size={13} />
              </button>
            </div>
          ))}
        </div>
      )}

      {/* ============ JOINTS SECTION ============ */}
      <div style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        marginTop: 8,
        marginBottom: 10,
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span style={{ fontSize: 18 }}>🌿</span>
          <h2 style={{
            fontFamily: 'Georgia, serif',
            fontStyle: 'italic',
            fontWeight: 400,
            fontSize: 18,
            color: '#3A2820',
            margin: 0,
          }}>joints</h2>
        </div>
        <div style={{ fontSize: 11, color: '#8B6F47', fontStyle: 'italic' }}>
          {jointEntries.length} · {formatTimeLoss(jointMins)}
        </div>
      </div>

      {isToday && (
        <button onClick={() => setShowJointForm(true)} style={{
          width: '100%',
          padding: 14,
          background: '#5B8266',
          color: '#FBF3E2',
          border: 'none',
          borderRadius: 14,
          fontSize: 14,
          fontWeight: 500,
          fontFamily: 'inherit',
          cursor: 'pointer',
          marginBottom: 14,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 8,
        }}>
          <span style={{ fontSize: 16 }}>🌿</span> log a joint
        </button>
      )}

      {showJointForm && <SubstanceForm onSave={addJoint} onCancel={() => setShowJointForm(false)} triggers={JOINT_TRIGGERS} accent="#5B8266" label="what triggered this one?" />}

      {jointEntries.length === 0 ? (
        <div style={{
          padding: 24,
          textAlign: 'center',
          fontFamily: 'Georgia, serif',
          fontStyle: 'italic',
          color: '#8B6F47',
          background: 'rgba(255,255,255,0.4)',
          borderRadius: 14,
          fontSize: 12,
          marginBottom: 20,
        }}>
          {isToday ? "no joints logged yet today" : "nothing logged this day."}
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginBottom: 20 }}>
          {jointEntries.slice().sort((a,b) => b.time.localeCompare(a.time)).map(e => (
            <div key={e.id} style={{
              background: 'rgba(255,255,255,0.6)',
              borderRadius: 12,
              padding: '10px 14px',
              border: '1.5px solid rgba(58, 40, 32, 0.08)',
              borderLeft: '3px solid #5B8266',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 10,
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 12, flex: 1 }}>
                <div style={{
                  fontFamily: 'Georgia, serif',
                  fontStyle: 'italic',
                  fontSize: 15,
                  color: '#5B8266',
                  fontWeight: 600,
                  minWidth: 44,
                }}>{e.time}</div>
                <div style={{ flex: 1 }}>
                  <div style={{ fontSize: 12, color: '#3A2820', fontWeight: 500 }}>{e.trigger}</div>
                  <div style={{ fontSize: 10, color: '#8B6F47', fontStyle: 'italic', marginTop: 1 }}>felt: {e.feeling}</div>
                </div>
              </div>
              <button onClick={() => deleteJoint(e.id)} style={{ background: 'none', border: 'none', color: '#8B6F47', cursor: 'pointer', padding: 4 }}>
                <Trash2 size={13} />
              </button>
            </div>
          ))}
        </div>
      )}

      <div style={{
        marginTop: 16,
        padding: '12px 14px',
        background: 'rgba(58, 40, 32, 0.04)',
        borderRadius: 10,
        fontSize: 11,
        color: '#8B6F47',
        fontStyle: 'italic',
        lineHeight: 1.5,
      }}>
        rough math: cigs cost ~15 mins of focus each. joints cost ~90 mins. not exact — but a useful approximation. <br/>
        the goal isn't to feel bad. it's to make the cost visible.
      </div>

      <TriggerSummary smoking={smoking} />
    </div>
  );
}

// Reusable form for both cigs and joints
function SubstanceForm({ onSave, onCancel, triggers, accent, label }) {
  const [trigger, setTrigger] = useState(null);
  const [feeling, setFeeling] = useState(null);

  return (
    <div style={{
      background: 'rgba(58, 40, 32, 0.04)',
      borderRadius: 16,
      padding: 18,
      marginBottom: 18,
      border: '1.5px solid rgba(58, 40, 32, 0.1)',
    }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
        <div style={{ fontFamily: 'Georgia, serif', fontStyle: 'italic', fontSize: 15, color: '#3A2820' }}>{label}</div>
        <button onClick={onCancel} style={{ background: 'none', border: 'none', color: '#8B6F47', cursor: 'pointer' }}>
          <X size={18} />
        </button>
      </div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 18 }}>
        {triggers.map(t => (
          <button key={t} onClick={() => setTrigger(t)} style={{
            padding: '7px 12px',
            background: trigger === t ? accent : 'rgba(255,255,255,0.6)',
            color: trigger === t ? '#FBF3E2' : '#3A2820',
            border: `1.5px solid ${trigger === t ? accent : 'rgba(58, 40, 32, 0.15)'}`,
            borderRadius: 18,
            fontSize: 12,
            fontFamily: 'inherit',
            cursor: 'pointer',
          }}>{t}</button>
        ))}
      </div>

      <div style={{ fontFamily: 'Georgia, serif', fontStyle: 'italic', fontSize: 15, color: '#3A2820', marginBottom: 10 }}>how do you feel after?</div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 18 }}>
        {FEELINGS.map(f => (
          <button key={f} onClick={() => setFeeling(f)} style={{
            padding: '7px 12px',
            background: feeling === f ? '#7D5BA6' : 'rgba(255,255,255,0.6)',
            color: feeling === f ? '#FBF3E2' : '#3A2820',
            border: `1.5px solid ${feeling === f ? '#7D5BA6' : 'rgba(58, 40, 32, 0.15)'}`,
            borderRadius: 18,
            fontSize: 12,
            fontFamily: 'inherit',
            cursor: 'pointer',
          }}>{f}</button>
        ))}
      </div>

      <button
        onClick={() => onSave(trigger || 'unspecified', feeling || 'unspecified')}
        style={{
          width: '100%',
          padding: 14,
          background: '#3A2820',
          color: '#FBF3E2',
          border: 'none',
          borderRadius: 12,
          fontSize: 14,
          fontWeight: 500,
          fontFamily: 'inherit',
          cursor: 'pointer',
        }}>
        save
      </button>
    </div>
  );
}

function SmokingForm({ onSave, onCancel }) {
  const [trigger, setTrigger] = useState(null);
  const [feeling, setFeeling] = useState(null);

  return (
    <div style={{
      background: 'rgba(58, 40, 32, 0.04)',
      borderRadius: 16,
      padding: 18,
      marginBottom: 18,
      border: '1.5px solid rgba(58, 40, 32, 0.1)',
    }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
        <div style={{ fontFamily: 'Georgia, serif', fontStyle: 'italic', fontSize: 15, color: '#3A2820' }}>what triggered this one?</div>
        <button onClick={onCancel} style={{ background: 'none', border: 'none', color: '#8B6F47', cursor: 'pointer' }}>
          <X size={18} />
        </button>
      </div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 18 }}>
        {TRIGGERS.map(t => (
          <button key={t} onClick={() => setTrigger(t)} style={{
            padding: '7px 12px',
            background: trigger === t ? '#C0432E' : 'rgba(255,255,255,0.6)',
            color: trigger === t ? '#FBF3E2' : '#3A2820',
            border: `1.5px solid ${trigger === t ? '#C0432E' : 'rgba(58, 40, 32, 0.15)'}`,
            borderRadius: 18,
            fontSize: 12,
            fontFamily: 'inherit',
            cursor: 'pointer',
          }}>{t}</button>
        ))}
      </div>

      <div style={{ fontFamily: 'Georgia, serif', fontStyle: 'italic', fontSize: 15, color: '#3A2820', marginBottom: 10 }}>how do you feel after?</div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 18 }}>
        {FEELINGS.map(f => (
          <button key={f} onClick={() => setFeeling(f)} style={{
            padding: '7px 12px',
            background: feeling === f ? '#7D5BA6' : 'rgba(255,255,255,0.6)',
            color: feeling === f ? '#FBF3E2' : '#3A2820',
            border: `1.5px solid ${feeling === f ? '#7D5BA6' : 'rgba(58, 40, 32, 0.15)'}`,
            borderRadius: 18,
            fontSize: 12,
            fontFamily: 'inherit',
            cursor: 'pointer',
          }}>{f}</button>
        ))}
      </div>

      <button
        onClick={() => onSave(trigger || 'unspecified', feeling || 'unspecified')}
        style={{
          width: '100%',
          padding: 14,
          background: '#3A2820',
          color: '#FBF3E2',
          border: 'none',
          borderRadius: 12,
          fontSize: 14,
          fontWeight: 500,
          fontFamily: 'inherit',
          cursor: 'pointer',
        }}>
        save
      </button>
    </div>
  );
}

function TriggerSummary({ smoking }) {
  const all = Object.values(smoking).flat();
  if (all.length < 3) return null;
  const counts = {};
  all.forEach(e => { counts[e.trigger] = (counts[e.trigger] || 0) + 1; });
  const top = Object.entries(counts).sort((a,b) => b[1] - a[1]).slice(0, 3);

  return (
    <div style={{ marginTop: 24 }}>
      <SectionTitle>your patterns, all time</SectionTitle>
      <div style={{
        background: 'rgba(255,255,255,0.5)',
        borderRadius: 14,
        padding: 16,
        border: '1.5px solid rgba(58, 40, 32, 0.08)',
      }}>
        <div style={{ fontFamily: 'Georgia, serif', fontStyle: 'italic', fontSize: 13, color: '#8B6F47', marginBottom: 10 }}>
          what most often lights you up:
        </div>
        {top.map(([trigger, count], i) => (
          <div key={trigger} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '6px 0' }}>
            <div style={{ fontSize: 13, color: '#3A2820', fontWeight: i === 0 ? 600 : 400 }}>
              {i+1}. {trigger}
            </div>
            <div style={{ fontSize: 12, color: '#C0432E', fontWeight: 600 }}>{count}×</div>
          </div>
        ))}
      </div>
    </div>
  );
}

// ============================================
// MEALS
// ============================================
const MEAL_TAGS = ['protein', 'veg', 'fruit', 'dairy', 'home-made', 'ordered', 'sweet', 'fried', 'junk'];

function MealsTab({ currentDate, meals, setMeals }) {
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState(null);
  const day = meals[currentDate] || { entries: [], water: 0 };

  const addMeal = (m) => {
    const entry = { id: Date.now(), ...m };
    const next = { ...day, entries: [...day.entries, entry] };
    setMeals({ ...meals, [currentDate]: next });
    setShowForm(false);
  };

  const updateMeal = (id, updates) => {
    const next = {
      ...day,
      entries: day.entries.map(e => e.id === id ? { ...e, ...updates } : e),
    };
    setMeals({ ...meals, [currentDate]: next });
    setEditing(null);
  };

  const deleteMeal = (id) => {
    setMeals({ ...meals, [currentDate]: { ...day, entries: day.entries.filter(e => e.id !== id) } });
  };

  const setWater = (n) => {
    setMeals({ ...meals, [currentDate]: { ...day, water: Math.max(0, n) } });
  };

  const totalCost = day.entries.reduce((s,e) => s + (e.cost || 0), 0);
  const proteinCount = day.entries.filter(e => (e.tags || []).includes('protein')).length;
  const vegCount = day.entries.filter(e => (e.tags || []).includes('veg')).length;

  return (
    <div>
      <div style={{
        background: 'linear-gradient(135deg, #5B8266 0%, #8AB07A 100%)',
        borderRadius: 20,
        padding: 18,
        marginTop: 6,
        marginBottom: 18,
        color: '#FBF3E2',
        border: '1.5px solid rgba(58, 40, 32, 0.1)',
      }}>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 12, textAlign: 'center' }}>
          <div>
            <div style={{ fontFamily: 'Georgia, serif', fontStyle: 'italic', fontSize: 28, fontWeight: 400 }}>{proteinCount}</div>
            <div style={{ fontSize: 10, opacity: 0.85 }}>protein meals</div>
          </div>
          <div>
            <div style={{ fontFamily: 'Georgia, serif', fontStyle: 'italic', fontSize: 28, fontWeight: 400 }}>{vegCount}</div>
            <div style={{ fontSize: 10, opacity: 0.85 }}>veg servings</div>
          </div>
          <div>
            <div style={{ fontFamily: 'Georgia, serif', fontStyle: 'italic', fontSize: 28, fontWeight: 400 }}>₹{totalCost}</div>
            <div style={{ fontSize: 10, opacity: 0.85 }}>food spend</div>
          </div>
        </div>
      </div>

      <SectionTitle>water · {day.water} glasses · aim for 6+</SectionTitle>
      <div style={{
        background: 'rgba(255,255,255,0.6)',
        borderRadius: 14,
        padding: 12,
        marginBottom: 18,
        border: '1.5px solid rgba(58, 40, 32, 0.08)',
        display: 'flex',
        alignItems: 'center',
        gap: 8,
      }}>
        <button onClick={() => setWater(day.water - 1)} style={waterBtn}>−</button>
        <div style={{ flex: 1, display: 'flex', gap: 3, justifyContent: 'center' }}>
          {[...Array(8)].map((_, i) => (
            <div key={i} style={{
              width: 18, height: 28,
              borderRadius: '0 0 4px 4px',
              border: '1.5px solid #3D5A80',
              background: i < day.water ? '#3D5A80' : 'transparent',
              transition: 'all 0.2s',
            }} />
          ))}
        </div>
        <button onClick={() => setWater(day.water + 1)} style={waterBtn}>+</button>
      </div>

      {currentDate === todayKey() && (
        <button onClick={() => setShowForm(true)} style={{
          width: '100%',
          padding: 16,
          background: '#3A2820',
          color: '#FBF3E2',
          border: 'none',
          borderRadius: 14,
          fontSize: 15,
          fontWeight: 500,
          fontFamily: 'inherit',
          cursor: 'pointer',
          marginBottom: 18,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 8,
        }}>
          <UtensilsCrossed size={18} /> log a meal
        </button>
      )}

      {showForm && <MealForm onSave={addMeal} onCancel={() => setShowForm(false)} />}

      <SectionTitle>meals</SectionTitle>
      {day.entries.length === 0 ? (
        <div style={{
          padding: 32,
          textAlign: 'center',
          fontFamily: 'Georgia, serif',
          fontStyle: 'italic',
          color: '#8B6F47',
          background: 'rgba(255,255,255,0.4)',
          borderRadius: 14,
          fontSize: 13,
        }}>
          no meals logged yet.
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {day.entries.slice().sort((a, b) => (a.time || '').localeCompare(b.time || '')).map(e => (
            editing === e.id ? (
              <MealForm
                key={e.id}
                initial={e}
                onSave={(updates) => updateMeal(e.id, updates)}
                onCancel={() => setEditing(null)}
              />
            ) : (
            <div key={e.id} style={{
              background: 'rgba(255,255,255,0.6)',
              borderRadius: 12,
              padding: 14,
              border: '1.5px solid rgba(58, 40, 32, 0.08)',
            }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                <div style={{ flex: 1 }}>
                  <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, marginBottom: 4 }}>
                    {e.time && (
                      <div style={{
                        fontFamily: 'Georgia, serif',
                        fontStyle: 'italic',
                        fontSize: 13,
                        color: '#5B8266',
                        fontWeight: 600,
                        minWidth: 44,
                      }}>{e.time}</div>
                    )}
                    <div style={{ fontSize: 14, color: '#3A2820', fontWeight: 500 }}>{e.what}</div>
                  </div>
                  {(e.tags || []).length > 0 && (
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginTop: 6, marginLeft: e.time ? 52 : 0 }}>
                      {(e.tags || []).map(t => (
                        <span key={t} style={{
                          fontSize: 10,
                          padding: '2px 8px',
                          borderRadius: 10,
                          background: t === 'protein' ? '#5B8266' : t === 'veg' ? '#8AB07A' :
                                       t === 'junk' || t === 'fried' ? '#C0432E' : 'rgba(58, 40, 32, 0.15)',
                          color: ['protein','veg','junk','fried'].includes(t) ? '#FBF3E2' : '#3A2820',
                          fontWeight: 500,
                        }}>{t}</span>
                      ))}
                    </div>
                  )}
                </div>
                <div style={{ textAlign: 'right', display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 4 }}>
                  <div style={{ fontFamily: 'Georgia, serif', fontStyle: 'italic', fontSize: 16, color: '#3A2820' }}>₹{e.cost || 0}</div>
                  <div style={{ display: 'flex', gap: 4 }}>
                    <button onClick={() => setEditing(e.id)} style={{ background: 'none', border: 'none', color: '#8B6F47', cursor: 'pointer', padding: 4 }}>
                      <Pencil size={12} />
                    </button>
                    <button onClick={() => deleteMeal(e.id)} style={{ background: 'none', border: 'none', color: '#8B6F47', cursor: 'pointer', padding: 4 }}>
                      <Trash2 size={12} />
                    </button>
                  </div>
                </div>
              </div>
            </div>
            )
          ))}
        </div>
      )}
    </div>
  );
}

const waterBtn = {
  width: 36, height: 36, borderRadius: '50%',
  border: '1.5px solid rgba(58, 40, 32, 0.15)',
  background: 'rgba(255,255,255,0.6)',
  color: '#3A2820',
  fontSize: 18, fontWeight: 600,
  cursor: 'pointer',
  fontFamily: 'inherit',
};

function MealForm({ onSave, onCancel, initial }) {
  const nowTime = () => {
    const d = new Date();
    return `${String(d.getHours()).padStart(2,'0')}:${String(d.getMinutes()).padStart(2,'0')}`;
  };
  const [what, setWhat] = useState(initial?.what || '');
  const [cost, setCost] = useState(initial?.cost ? String(initial.cost) : '');
  const [tags, setTags] = useState(initial?.tags || []);
  const [time, setTime] = useState(initial?.time || nowTime());

  const toggle = (t) => setTags(tags.includes(t) ? tags.filter(x => x !== t) : [...tags, t]);

  return (
    <div style={{
      background: 'rgba(58, 40, 32, 0.04)',
      borderRadius: 16,
      padding: 18,
      marginBottom: 18,
      border: '1.5px solid rgba(58, 40, 32, 0.1)',
    }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
        <div style={{ fontFamily: 'Georgia, serif', fontStyle: 'italic', fontSize: 15, color: '#3A2820' }}>
          {initial ? 'edit meal' : 'what did you eat?'}
        </div>
        <button onClick={onCancel} style={{ background: 'none', border: 'none', color: '#8B6F47', cursor: 'pointer' }}>
          <X size={18} />
        </button>
      </div>
      <input
        value={what}
        onChange={e => setWhat(e.target.value)}
        placeholder="e.g. dal chawal + curd"
        style={inputStyle}
      />
      <div style={{ display: 'flex', gap: 10, marginTop: 10 }}>
        <input
          value={cost}
          onChange={e => setCost(e.target.value.replace(/\D/g, ''))}
          placeholder="cost (₹)"
          inputMode="numeric"
          style={{ ...inputStyle, flex: 1 }}
        />
        <input
          type="time"
          value={time}
          onChange={e => setTime(e.target.value)}
          style={{ ...inputStyle, flex: 1, fontFamily: 'inherit' }}
        />
      </div>
      <div style={{ marginTop: 14, marginBottom: 8, fontSize: 12, color: '#8B6F47', fontStyle: 'italic' }}>tag it (optional):</div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 16 }}>
        {MEAL_TAGS.map(t => (
          <button key={t} onClick={() => toggle(t)} style={{
            padding: '7px 12px',
            background: tags.includes(t) ? '#5B8266' : 'rgba(255,255,255,0.6)',
            color: tags.includes(t) ? '#FBF3E2' : '#3A2820',
            border: `1.5px solid ${tags.includes(t) ? '#5B8266' : 'rgba(58, 40, 32, 0.15)'}`,
            borderRadius: 18,
            fontSize: 12,
            fontFamily: 'inherit',
            cursor: 'pointer',
          }}>{t}</button>
        ))}
      </div>
      <button
        onClick={() => what && onSave({ what, cost: parseInt(cost) || 0, tags, time })}
        disabled={!what}
        style={{
          width: '100%',
          padding: 14,
          background: what ? '#3A2820' : 'rgba(58, 40, 32, 0.3)',
          color: '#FBF3E2',
          border: 'none',
          borderRadius: 12,
          fontSize: 14,
          fontWeight: 500,
          fontFamily: 'inherit',
          cursor: what ? 'pointer' : 'not-allowed',
        }}>
        save
      </button>
    </div>
  );
}

const inputStyle = {
  width: '100%',
  padding: '12px 14px',
  background: 'rgba(255,255,255,0.7)',
  border: '1.5px solid rgba(58, 40, 32, 0.15)',
  borderRadius: 10,
  fontSize: 14,
  fontFamily: 'inherit',
  color: '#3A2820',
  outline: 'none',
  boxSizing: 'border-box',
};

// ============================================
// EXPENSES
// ============================================
const EXPENSE_CATS = [
  { id: 'food', label: 'food', emoji: '🍱', color: '#5B8266' },
  { id: 'drinks', label: 'alcohol', emoji: '🍺', color: '#C0432E' },
  { id: 'smokes', label: 'cigs/vape', emoji: '🚬', color: '#8B6F47' },
  { id: 'transport', label: 'transport', emoji: '🚗', color: '#3D5A80' },
  { id: 'rent', label: 'rent/bills', emoji: '🏠', color: '#7D5BA6' },
  { id: 'fun', label: 'fun/social', emoji: '🎉', color: '#E8A878' },
  { id: 'health', label: 'health', emoji: '💊', color: '#A8C49A' },
  { id: 'other', label: 'other', emoji: '•', color: '#8B6F47' },
];

function ExpensesTab({ currentDate, expenses, setExpenses }) {
  const [showForm, setShowForm] = useState(false);
  const entries = expenses[currentDate] || [];
  const total = entries.reduce((s,e) => s + e.amount, 0);

  // 7 day total
  const last7 = last7Days();
  const week_total = last7.reduce((s,d) => s + (expenses[d] || []).reduce((a,b) => a + b.amount, 0), 0);

  // By category for today
  const byCat = useMemo(() => {
    const m = {};
    entries.forEach(e => { m[e.category] = (m[e.category] || 0) + e.amount; });
    return Object.entries(m).sort((a,b) => b[1] - a[1]);
  }, [entries]);

  const addExpense = (cat, amt, note) => {
    const entry = { id: Date.now(), category: cat, amount: amt, note };
    setExpenses({ ...expenses, [currentDate]: [...entries, entry] });
    setShowForm(false);
  };
  const deleteEntry = (id) => {
    setExpenses({ ...expenses, [currentDate]: entries.filter(e => e.id !== id) });
  };

  return (
    <div>
      <div style={{
        background: 'linear-gradient(135deg, #7D5BA6 0%, #A899C2 100%)',
        borderRadius: 20,
        padding: 20,
        marginTop: 6,
        marginBottom: 18,
        color: '#FBF3E2',
        textAlign: 'center',
        border: '1.5px solid rgba(58, 40, 32, 0.1)',
      }}>
        <div style={{ fontFamily: 'Georgia, serif', fontStyle: 'italic', fontSize: 13, opacity: 0.85 }}>spent {dateLabel(currentDate)}</div>
        <div style={{ fontFamily: 'Georgia, serif', fontStyle: 'italic', fontSize: 48, fontWeight: 400, lineHeight: 1, marginTop: 4 }}>
          ₹{total.toLocaleString('en-IN')}
        </div>
        <div style={{ fontSize: 11, opacity: 0.75, marginTop: 8 }}>
          last 7 days: ₹{week_total.toLocaleString('en-IN')}
        </div>
      </div>

      {currentDate === todayKey() && (
        <button onClick={() => setShowForm(true)} style={{
          width: '100%',
          padding: 16,
          background: '#3A2820',
          color: '#FBF3E2',
          border: 'none',
          borderRadius: 14,
          fontSize: 15,
          fontWeight: 500,
          fontFamily: 'inherit',
          cursor: 'pointer',
          marginBottom: 18,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 8,
        }}>
          <Wallet size={18} /> log spend
        </button>
      )}

      {showForm && <ExpenseForm onSave={addExpense} onCancel={() => setShowForm(false)} />}

      {byCat.length > 0 && (
        <>
          <SectionTitle>by category</SectionTitle>
          <div style={{
            background: 'rgba(255,255,255,0.6)',
            borderRadius: 14,
            padding: 14,
            marginBottom: 18,
            border: '1.5px solid rgba(58, 40, 32, 0.08)',
          }}>
            {byCat.map(([cat, amt]) => {
              const c = EXPENSE_CATS.find(x => x.id === cat) || EXPENSE_CATS[7];
              const pct = (amt / total) * 100;
              return (
                <div key={cat} style={{ padding: '6px 0' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                    <div style={{ fontSize: 13, color: '#3A2820' }}>{c.emoji} {c.label}</div>
                    <div style={{ fontSize: 13, color: c.color, fontWeight: 600 }}>₹{amt.toLocaleString('en-IN')}</div>
                  </div>
                  <div style={{ height: 5, background: 'rgba(58, 40, 32, 0.08)', borderRadius: 3, overflow: 'hidden' }}>
                    <div style={{ width: `${pct}%`, height: '100%', background: c.color, borderRadius: 3 }} />
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}

      <SectionTitle>entries</SectionTitle>
      {entries.length === 0 ? (
        <div style={{
          padding: 32, textAlign: 'center',
          fontFamily: 'Georgia, serif', fontStyle: 'italic',
          color: '#8B6F47',
          background: 'rgba(255,255,255,0.4)',
          borderRadius: 14, fontSize: 13,
        }}>
          no spending logged yet.
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {entries.slice().reverse().map(e => {
            const c = EXPENSE_CATS.find(x => x.id === e.category) || EXPENSE_CATS[7];
            return (
              <div key={e.id} style={{
                background: 'rgba(255,255,255,0.6)',
                borderRadius: 12,
                padding: '12px 14px',
                border: '1.5px solid rgba(58, 40, 32, 0.08)',
                display: 'flex',
                alignItems: 'center',
                gap: 10,
              }}>
                <div style={{ fontSize: 22 }}>{c.emoji}</div>
                <div style={{ flex: 1 }}>
                  <div style={{ fontSize: 13, color: '#3A2820', fontWeight: 500 }}>{c.label}</div>
                  {e.note && <div style={{ fontSize: 11, color: '#8B6F47', fontStyle: 'italic', marginTop: 2 }}>{e.note}</div>}
                </div>
                <div style={{ fontFamily: 'Georgia, serif', fontStyle: 'italic', fontSize: 17, color: c.color, fontWeight: 500 }}>₹{e.amount}</div>
                <button onClick={() => deleteEntry(e.id)} style={{ background: 'none', border: 'none', color: '#8B6F47', cursor: 'pointer', padding: 4 }}>
                  <Trash2 size={14} />
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function ExpenseForm({ onSave, onCancel }) {
  const [cat, setCat] = useState(null);
  const [amt, setAmt] = useState('');
  const [note, setNote] = useState('');

  return (
    <div style={{
      background: 'rgba(58, 40, 32, 0.04)',
      borderRadius: 16, padding: 18, marginBottom: 18,
      border: '1.5px solid rgba(58, 40, 32, 0.1)',
    }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
        <div style={{ fontFamily: 'Georgia, serif', fontStyle: 'italic', fontSize: 15, color: '#3A2820' }}>spent on what?</div>
        <button onClick={onCancel} style={{ background: 'none', border: 'none', color: '#8B6F47', cursor: 'pointer' }}>
          <X size={18} />
        </button>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 6, marginBottom: 16 }}>
        {EXPENSE_CATS.map(c => (
          <button key={c.id} onClick={() => setCat(c.id)} style={{
            padding: '10px 4px',
            background: cat === c.id ? c.color : 'rgba(255,255,255,0.7)',
            color: cat === c.id ? '#FBF3E2' : '#3A2820',
            border: `1.5px solid ${cat === c.id ? c.color : 'rgba(58, 40, 32, 0.15)'}`,
            borderRadius: 10,
            fontSize: 10,
            fontFamily: 'inherit',
            cursor: 'pointer',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: 2,
          }}>
            <div style={{ fontSize: 18 }}>{c.emoji}</div>
            <div>{c.label}</div>
          </button>
        ))}
      </div>
      <input
        value={amt}
        onChange={e => setAmt(e.target.value.replace(/\D/g, ''))}
        placeholder="amount (₹)"
        inputMode="numeric"
        style={inputStyle}
      />
      <input
        value={note}
        onChange={e => setNote(e.target.value)}
        placeholder="note (optional)"
        style={{ ...inputStyle, marginTop: 10 }}
      />
      <button
        onClick={() => cat && amt && onSave(cat, parseInt(amt), note)}
        disabled={!cat || !amt}
        style={{
          marginTop: 14,
          width: '100%', padding: 14,
          background: (cat && amt) ? '#3A2820' : 'rgba(58, 40, 32, 0.3)',
          color: '#FBF3E2', border: 'none', borderRadius: 12,
          fontSize: 14, fontWeight: 500, fontFamily: 'inherit',
          cursor: (cat && amt) ? 'pointer' : 'not-allowed',
        }}>
        save
      </button>
    </div>
  );
}

// ============================================
// PLANS / GOALS / REMINDERS
// ============================================
const REMINDER_CATEGORIES = [
  { id: 'rent', label: 'rent / bills', emoji: '🏠', color: '#7D5BA6' },
  { id: 'meet', label: 'meeting', emoji: '🤝', color: '#3D5A80' },
  { id: 'call', label: 'call someone', emoji: '📞', color: '#5B8266' },
  { id: 'health', label: 'health', emoji: '💊', color: '#A8C49A' },
  { id: 'other', label: 'other', emoji: '⏰', color: '#E8A878' },
];

function PlansTab({ currentDate, habits, setHabits, habitDefs, setHabitDefs, weeklyGoals, setWeeklyGoals, monthlyGoals, setMonthlyGoals, reminders, setReminders }) {
  const [view, setView] = useState('today');

  return (
    <div>
      {/* Segmented control */}
      <div style={{
        display: 'flex',
        gap: 4,
        background: 'rgba(58, 40, 32, 0.06)',
        padding: 4,
        borderRadius: 12,
        marginTop: 6,
        marginBottom: 18,
      }}>
        {[
          { id: 'today', label: 'today' },
          { id: 'week', label: 'week' },
          { id: 'month', label: 'month' },
          { id: 'reminders', label: 'reminders' },
        ].map(v => (
          <button key={v.id} onClick={() => setView(v.id)} style={{
            flex: 1,
            padding: '8px 4px',
            background: view === v.id ? '#FBF3E2' : 'transparent',
            color: view === v.id ? '#3A2820' : '#8B6F47',
            border: 'none',
            borderRadius: 10,
            fontSize: 12,
            fontWeight: view === v.id ? 600 : 500,
            fontFamily: 'inherit',
            cursor: 'pointer',
            boxShadow: view === v.id ? '0 1px 4px rgba(58, 40, 32, 0.1)' : 'none',
            transition: 'all 0.15s',
          }}>
            {v.label}
          </button>
        ))}
      </div>

      {view === 'today' && <DailyHabitsView
        currentDate={currentDate}
        habits={habits} setHabits={setHabits}
        habitDefs={habitDefs} setHabitDefs={setHabitDefs}
      />}
      {view === 'week' && <WeeklyGoalsView weeklyGoals={weeklyGoals} setWeeklyGoals={setWeeklyGoals} />}
      {view === 'month' && <MonthlyGoalsView monthlyGoals={monthlyGoals} setMonthlyGoals={setMonthlyGoals} />}
      {view === 'reminders' && <RemindersView reminders={reminders} setReminders={setReminders} />}
    </div>
  );
}

// ============================================
// DAILY HABITS (the original habits UI, extracted)
// ============================================
function DailyHabitsView({ currentDate, habits, setHabits, habitDefs, setHabitDefs }) {
  const today = habits[currentDate] || {};
  const [showAdd, setShowAdd] = useState(false);
  const [newName, setNewName] = useState('');

  const toggle = (id) => {
    const next = { ...today, [id]: !today[id] };
    setHabits({ ...habits, [currentDate]: next });
  };

  const addHabit = () => {
    if (!newName.trim()) return;
    setHabitDefs([...habitDefs, { id: `h_${Date.now()}`, name: newName.trim(), emoji: '✦' }]);
    setNewName('');
    setShowAdd(false);
  };

  const removeHabit = (id) => {
    setHabitDefs(habitDefs.filter(h => h.id !== id));
  };

  const done = habitDefs.filter(h => today[h.id]).length;
  const pct = habitDefs.length ? (done / habitDefs.length) * 100 : 0;

  // streak: count consecutive days where 50%+ of habits were done
  const computeStreak = () => {
    let s = 0;
    const today_str = todayKey();
    for (let i = 0; i < 365; i++) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      const k = `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
      const day = habits[k] || {};
      const dayDone = habitDefs.filter(h => day[h.id]).length;
      if (dayDone >= Math.ceil(habitDefs.length / 2)) s++;
      else if (k !== today_str) break;
      else continue; // today doesn't break streak if not done yet
    }
    return s;
  };

  const streak = computeStreak();

  return (
    <div>
      <div style={{
        background: pct === 100 ? 'linear-gradient(135deg, #5B8266 0%, #8AB07A 100%)' :
                    pct >= 50 ? 'linear-gradient(135deg, #E8A878 0%, #F0D58A 100%)' :
                    'linear-gradient(135deg, #8B6F47 0%, #A89270 100%)',
        borderRadius: 20, padding: 20, marginTop: 6, marginBottom: 18,
        color: '#FBF3E2', textAlign: 'center',
        border: '1.5px solid rgba(58, 40, 32, 0.1)',
      }}>
        <div style={{ fontFamily: 'Georgia, serif', fontStyle: 'italic', fontSize: 13, opacity: 0.85 }}>
          {dateLabel(currentDate)}
        </div>
        <div style={{ fontFamily: 'Georgia, serif', fontStyle: 'italic', fontSize: 40, fontWeight: 400, lineHeight: 1, marginTop: 8 }}>
          {done} / {habitDefs.length}
        </div>
        <div style={{ fontSize: 12, opacity: 0.85, marginTop: 6 }}>
          {streak > 0 ? `${streak} day streak` : 'start a streak today'}
        </div>
      </div>

      <SectionTitle>daily check-ins</SectionTitle>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 18 }}>
        {habitDefs.map(h => (
          <div key={h.id} style={{
            background: today[h.id] ? 'rgba(91, 130, 102, 0.15)' : 'rgba(255,255,255,0.6)',
            borderRadius: 14,
            padding: '14px 16px',
            border: `1.5px solid ${today[h.id] ? '#5B8266' : 'rgba(58, 40, 32, 0.08)'}`,
            display: 'flex',
            alignItems: 'center',
            gap: 12,
            cursor: 'pointer',
            transition: 'all 0.2s',
          }} onClick={() => toggle(h.id)}>
            <div style={{
              width: 28, height: 28, borderRadius: 8,
              border: `2px solid ${today[h.id] ? '#5B8266' : 'rgba(58, 40, 32, 0.3)'}`,
              background: today[h.id] ? '#5B8266' : 'transparent',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              transition: 'all 0.2s',
            }}>
              {today[h.id] && <Check size={16} color="#FBF3E2" strokeWidth={3} />}
            </div>
            <div style={{ fontSize: 20 }}>{h.emoji}</div>
            <div style={{
              flex: 1,
              fontSize: 14,
              color: '#3A2820',
              textDecoration: today[h.id] ? 'line-through' : 'none',
              opacity: today[h.id] ? 0.6 : 1,
            }}>{h.name}</div>
            <button onClick={(e) => { e.stopPropagation(); removeHabit(h.id); }} style={{
              background: 'none', border: 'none', color: '#8B6F47', cursor: 'pointer', padding: 4, opacity: 0.5,
            }}>
              <X size={14} />
            </button>
          </div>
        ))}
      </div>

      {!showAdd ? (
        <button onClick={() => setShowAdd(true)} style={{
          width: '100%', padding: 14,
          background: 'transparent',
          color: '#8B6F47', border: '1.5px dashed rgba(58, 40, 32, 0.25)',
          borderRadius: 14, fontSize: 13, fontFamily: 'inherit', cursor: 'pointer',
          display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6,
        }}>
          <Plus size={16} /> add a goal
        </button>
      ) : (
        <div style={{
          background: 'rgba(58, 40, 32, 0.04)',
          borderRadius: 14, padding: 14,
          border: '1.5px solid rgba(58, 40, 32, 0.1)',
        }}>
          <input
            value={newName}
            onChange={e => setNewName(e.target.value)}
            placeholder="e.g. 30 min of building"
            autoFocus
            style={inputStyle}
          />
          <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
            <button onClick={() => { setShowAdd(false); setNewName(''); }} style={{
              flex: 1, padding: 11,
              background: 'rgba(255,255,255,0.6)',
              color: '#3A2820', border: '1.5px solid rgba(58, 40, 32, 0.15)',
              borderRadius: 10, fontSize: 13, fontFamily: 'inherit', cursor: 'pointer',
            }}>cancel</button>
            <button onClick={addHabit} style={{
              flex: 1, padding: 11,
              background: '#3A2820',
              color: '#FBF3E2', border: 'none',
              borderRadius: 10, fontSize: 13, fontFamily: 'inherit', cursor: 'pointer',
            }}>add</button>
          </div>
        </div>
      )}

      <div style={{ marginTop: 24, padding: '14px 16px', background: 'rgba(91, 130, 102, 0.08)', borderRadius: 12, borderLeft: '3px solid #5B8266' }}>
        <div style={{ fontFamily: 'Georgia, serif', fontStyle: 'italic', fontSize: 13, color: '#3A2820', lineHeight: 1.5 }}>
          half the goals on a hard day is still movement. don't break the streak by quitting on a bad day. break it only by intentional rest.
        </div>
      </div>
    </div>
  );
}

// ============================================
// WEEKLY GOALS
// ============================================
function WeeklyGoalsView({ weeklyGoals, setWeeklyGoals }) {
  const wkKey = weekKey();
  const goals = weeklyGoals[wkKey] || [];
  const [text, setText] = useState('');
  const done = goals.filter(g => g.done).length;
  const pct = goals.length ? (done / goals.length) * 100 : 0;

  const addGoal = () => {
    if (!text.trim()) return;
    const next = [...goals, { id: Date.now(), text: text.trim(), done: false }];
    setWeeklyGoals({ ...weeklyGoals, [wkKey]: next });
    setText('');
  };

  const toggle = (id) => {
    const next = goals.map(g => g.id === id ? { ...g, done: !g.done } : g);
    setWeeklyGoals({ ...weeklyGoals, [wkKey]: next });
  };

  const remove = (id) => {
    setWeeklyGoals({ ...weeklyGoals, [wkKey]: goals.filter(g => g.id !== id) });
  };

  // history: last 4 weeks if any
  const historyKeys = Object.keys(weeklyGoals).filter(k => k !== wkKey).sort().reverse().slice(0, 4);

  return (
    <div>
      <div style={{
        background: pct === 100 && goals.length > 0
          ? 'linear-gradient(135deg, #5B8266 0%, #8AB07A 100%)'
          : 'linear-gradient(135deg, #3D5A80 0%, #5B7CA0 100%)',
        borderRadius: 20, padding: 18, marginBottom: 18,
        color: '#FBF3E2', textAlign: 'center',
        border: '1.5px solid rgba(58, 40, 32, 0.1)',
      }}>
        <div style={{ fontFamily: 'Georgia, serif', fontStyle: 'italic', fontSize: 13, opacity: 0.85 }}>
          {weekLabel(wkKey)}
        </div>
        <div style={{ fontFamily: 'Georgia, serif', fontStyle: 'italic', fontSize: 40, fontWeight: 400, lineHeight: 1, marginTop: 8 }}>
          {done} / {goals.length || 0}
        </div>
        <div style={{ fontSize: 12, opacity: 0.85, marginTop: 6 }}>
          {goals.length === 0 ? 'pick 2 or 3 things you actually want to move this week' : pct === 100 ? 'all done. solid week.' : `${Math.round(pct)}% complete`}
        </div>
      </div>

      <SectionTitle>this week's goals</SectionTitle>
      {goals.length === 0 ? (
        <div style={{
          padding: 24, textAlign: 'center',
          fontFamily: 'Georgia, serif', fontStyle: 'italic', color: '#8B6F47',
          background: 'rgba(255,255,255,0.4)', borderRadius: 14, fontSize: 13, marginBottom: 16,
        }}>
          no goals yet. add 2-3 below.<br/>
          <span style={{ fontSize: 11 }}>think: things you can hit this week, not the year.</span>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 16 }}>
          {goals.map(g => (
            <div key={g.id} style={{
              background: g.done ? 'rgba(91, 130, 102, 0.15)' : 'rgba(255,255,255,0.6)',
              borderRadius: 14, padding: '14px 16px',
              border: `1.5px solid ${g.done ? '#5B8266' : 'rgba(58, 40, 32, 0.08)'}`,
              display: 'flex', alignItems: 'center', gap: 12,
              cursor: 'pointer', transition: 'all 0.2s',
            }} onClick={() => toggle(g.id)}>
              <div style={{
                width: 26, height: 26, borderRadius: 8,
                border: `2px solid ${g.done ? '#5B8266' : 'rgba(58, 40, 32, 0.3)'}`,
                background: g.done ? '#5B8266' : 'transparent',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                flexShrink: 0,
              }}>
                {g.done && <Check size={15} color="#FBF3E2" strokeWidth={3} />}
              </div>
              <div style={{
                flex: 1,
                fontSize: 14,
                color: '#3A2820',
                textDecoration: g.done ? 'line-through' : 'none',
                opacity: g.done ? 0.5 : 1,
                lineHeight: 1.4,
              }}>{g.text}</div>
              <button onClick={(e) => { e.stopPropagation(); remove(g.id); }} style={{
                background: 'none', border: 'none', color: '#8B6F47',
                cursor: 'pointer', padding: 4, opacity: 0.5,
              }}>
                <X size={14} />
              </button>
            </div>
          ))}
        </div>
      )}

      <div style={{
        background: 'rgba(58, 40, 32, 0.04)',
        borderRadius: 14, padding: 12,
        border: '1.5px solid rgba(58, 40, 32, 0.1)',
        display: 'flex', gap: 8,
      }}>
        <input
          value={text}
          onChange={e => setText(e.target.value)}
          onKeyDown={e => e.key === 'Enter' && addGoal()}
          placeholder="e.g. apply to 5 PM roles"
          style={{ ...inputStyle, marginBottom: 0 }}
        />
        <button onClick={addGoal} disabled={!text.trim()} style={{
          padding: '0 16px',
          background: text.trim() ? '#3A2820' : 'rgba(58, 40, 32, 0.3)',
          color: '#FBF3E2', border: 'none', borderRadius: 10,
          fontSize: 13, fontFamily: 'inherit', cursor: text.trim() ? 'pointer' : 'not-allowed',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
        }}>
          <Plus size={16} />
        </button>
      </div>

      {historyKeys.length > 0 && (
        <details style={{ marginTop: 22 }}>
          <summary style={{
            fontFamily: 'Georgia, serif', fontStyle: 'italic', fontSize: 13,
            color: '#8B6F47', cursor: 'pointer', padding: '8px 0',
          }}>past weeks · {historyKeys.length}</summary>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 10 }}>
            {historyKeys.map(k => {
              const past = weeklyGoals[k] || [];
              const pdone = past.filter(g => g.done).length;
              return (
                <div key={k} style={{
                  background: 'rgba(255,255,255,0.4)',
                  borderRadius: 10, padding: 10,
                  border: '1.5px solid rgba(58, 40, 32, 0.06)',
                }}>
                  <div style={{ fontSize: 11, color: '#8B6F47', fontStyle: 'italic', marginBottom: 4 }}>{k} · {pdone}/{past.length}</div>
                  {past.map(g => (
                    <div key={g.id} style={{
                      fontSize: 12,
                      color: g.done ? '#5B8266' : '#8B6F47',
                      textDecoration: g.done ? 'line-through' : 'none',
                      padding: '2px 0',
                    }}>
                      {g.done ? '✓' : '○'} {g.text}
                    </div>
                  ))}
                </div>
              );
            })}
          </div>
        </details>
      )}
    </div>
  );
}

// ============================================
// MONTHLY GOALS (same shape as weekly)
// ============================================
function MonthlyGoalsView({ monthlyGoals, setMonthlyGoals }) {
  const mKey = monthKey();
  const goals = monthlyGoals[mKey] || [];
  const [text, setText] = useState('');
  const done = goals.filter(g => g.done).length;
  const pct = goals.length ? (done / goals.length) * 100 : 0;

  const addGoal = () => {
    if (!text.trim()) return;
    const next = [...goals, { id: Date.now(), text: text.trim(), done: false }];
    setMonthlyGoals({ ...monthlyGoals, [mKey]: next });
    setText('');
  };

  const toggle = (id) => {
    const next = goals.map(g => g.id === id ? { ...g, done: !g.done } : g);
    setMonthlyGoals({ ...monthlyGoals, [mKey]: next });
  };

  const remove = (id) => {
    setMonthlyGoals({ ...monthlyGoals, [mKey]: goals.filter(g => g.id !== id) });
  };

  const historyKeys = Object.keys(monthlyGoals).filter(k => k !== mKey).sort().reverse().slice(0, 4);

  return (
    <div>
      <div style={{
        background: pct === 100 && goals.length > 0
          ? 'linear-gradient(135deg, #5B8266 0%, #8AB07A 100%)'
          : 'linear-gradient(135deg, #7D5BA6 0%, #A899C2 100%)',
        borderRadius: 20, padding: 18, marginBottom: 18,
        color: '#FBF3E2', textAlign: 'center',
        border: '1.5px solid rgba(58, 40, 32, 0.1)',
      }}>
        <div style={{ fontFamily: 'Georgia, serif', fontStyle: 'italic', fontSize: 13, opacity: 0.85 }}>
          {monthLabel(mKey)}
        </div>
        <div style={{ fontFamily: 'Georgia, serif', fontStyle: 'italic', fontSize: 40, fontWeight: 400, lineHeight: 1, marginTop: 8 }}>
          {done} / {goals.length || 0}
        </div>
        <div style={{ fontSize: 12, opacity: 0.85, marginTop: 6 }}>
          {goals.length === 0 ? '3-5 goals that matter for the month' : pct === 100 ? 'whole month complete.' : `${Math.round(pct)}% complete`}
        </div>
      </div>

      <SectionTitle>this month's goals</SectionTitle>
      {goals.length === 0 ? (
        <div style={{
          padding: 24, textAlign: 'center',
          fontFamily: 'Georgia, serif', fontStyle: 'italic', color: '#8B6F47',
          background: 'rgba(255,255,255,0.4)', borderRadius: 14, fontSize: 13, marginBottom: 16,
        }}>
          no monthly goals yet.<br/>
          <span style={{ fontSize: 11 }}>think bigger than a week, smaller than a year.</span>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 16 }}>
          {goals.map(g => (
            <div key={g.id} style={{
              background: g.done ? 'rgba(91, 130, 102, 0.15)' : 'rgba(255,255,255,0.6)',
              borderRadius: 14, padding: '14px 16px',
              border: `1.5px solid ${g.done ? '#5B8266' : 'rgba(58, 40, 32, 0.08)'}`,
              display: 'flex', alignItems: 'center', gap: 12,
              cursor: 'pointer', transition: 'all 0.2s',
            }} onClick={() => toggle(g.id)}>
              <div style={{
                width: 26, height: 26, borderRadius: 8,
                border: `2px solid ${g.done ? '#5B8266' : 'rgba(58, 40, 32, 0.3)'}`,
                background: g.done ? '#5B8266' : 'transparent',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                flexShrink: 0,
              }}>
                {g.done && <Check size={15} color="#FBF3E2" strokeWidth={3} />}
              </div>
              <div style={{
                flex: 1,
                fontSize: 14,
                color: '#3A2820',
                textDecoration: g.done ? 'line-through' : 'none',
                opacity: g.done ? 0.5 : 1,
                lineHeight: 1.4,
              }}>{g.text}</div>
              <button onClick={(e) => { e.stopPropagation(); remove(g.id); }} style={{
                background: 'none', border: 'none', color: '#8B6F47',
                cursor: 'pointer', padding: 4, opacity: 0.5,
              }}>
                <X size={14} />
              </button>
            </div>
          ))}
        </div>
      )}

      <div style={{
        background: 'rgba(58, 40, 32, 0.04)',
        borderRadius: 14, padding: 12,
        border: '1.5px solid rgba(58, 40, 32, 0.1)',
        display: 'flex', gap: 8,
      }}>
        <input
          value={text}
          onChange={e => setText(e.target.value)}
          onKeyDown={e => e.key === 'Enter' && addGoal()}
          placeholder="e.g. save ₹15k · finish ML revision"
          style={{ ...inputStyle, marginBottom: 0 }}
        />
        <button onClick={addGoal} disabled={!text.trim()} style={{
          padding: '0 16px',
          background: text.trim() ? '#3A2820' : 'rgba(58, 40, 32, 0.3)',
          color: '#FBF3E2', border: 'none', borderRadius: 10,
          fontSize: 13, fontFamily: 'inherit', cursor: text.trim() ? 'pointer' : 'not-allowed',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
        }}>
          <Plus size={16} />
        </button>
      </div>

      {historyKeys.length > 0 && (
        <details style={{ marginTop: 22 }}>
          <summary style={{
            fontFamily: 'Georgia, serif', fontStyle: 'italic', fontSize: 13,
            color: '#8B6F47', cursor: 'pointer', padding: '8px 0',
          }}>past months · {historyKeys.length}</summary>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 10 }}>
            {historyKeys.map(k => {
              const past = monthlyGoals[k] || [];
              const pdone = past.filter(g => g.done).length;
              return (
                <div key={k} style={{
                  background: 'rgba(255,255,255,0.4)',
                  borderRadius: 10, padding: 10,
                  border: '1.5px solid rgba(58, 40, 32, 0.06)',
                }}>
                  <div style={{ fontSize: 11, color: '#8B6F47', fontStyle: 'italic', marginBottom: 4 }}>{monthLabel(k)} · {pdone}/{past.length}</div>
                  {past.map(g => (
                    <div key={g.id} style={{
                      fontSize: 12,
                      color: g.done ? '#5B8266' : '#8B6F47',
                      textDecoration: g.done ? 'line-through' : 'none',
                      padding: '2px 0',
                    }}>
                      {g.done ? '✓' : '○'} {g.text}
                    </div>
                  ))}
                </div>
              );
            })}
          </div>
        </details>
      )}
    </div>
  );
}

// ============================================
// REMINDERS
// ============================================
function RemindersView({ reminders, setReminders }) {
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState(null);

  const enriched = reminders.map(r => {
    const next = reminderNextOccurrence(r);
    return { ...r, _next: next, _daysLeft: daysUntil(next) };
  }).sort((a, b) => (a._daysLeft ?? 9999) - (b._daysLeft ?? 9999));

  const addReminder = (r) => {
    setReminders([...reminders, { id: Date.now(), ...r }]);
    setShowForm(false);
  };

  const updateReminder = (id, updates) => {
    setReminders(reminders.map(r => r.id === id ? { ...r, ...updates } : r));
    setEditing(null);
  };

  const deleteReminder = (id) => {
    setReminders(reminders.filter(r => r.id !== id));
    setEditing(null);
  };

  return (
    <div>
      <div style={{
        background: 'linear-gradient(135deg, #E8A878 0%, #F0D58A 100%)',
        borderRadius: 20, padding: 18, marginBottom: 18,
        color: '#3A2820',
        border: '1.5px solid rgba(58, 40, 32, 0.1)',
        textAlign: 'center',
      }}>
        <div style={{ fontFamily: 'Georgia, serif', fontStyle: 'italic', fontSize: 13, opacity: 0.75 }}>
          reminders
        </div>
        <div style={{ fontFamily: 'Georgia, serif', fontStyle: 'italic', fontSize: 32, fontWeight: 400, lineHeight: 1, marginTop: 8 }}>
          {reminders.length}
        </div>
        <div style={{ fontSize: 11, opacity: 0.7, marginTop: 4 }}>
          {reminders.length === 0 ? 'rent · meets · anything you forget' : 'tap a card to edit'}
        </div>
      </div>

      <button onClick={() => setShowForm(true)} style={{
        width: '100%', padding: 14,
        background: '#3A2820', color: '#FBF3E2', border: 'none',
        borderRadius: 14, fontSize: 14, fontWeight: 500, fontFamily: 'inherit',
        cursor: 'pointer', marginBottom: 16,
        display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8,
      }}>
        <Bell size={16} /> add reminder
      </button>

      {showForm && <ReminderForm onSave={addReminder} onCancel={() => setShowForm(false)} />}
      {editing && <ReminderForm
        initial={editing}
        onSave={(u) => updateReminder(editing.id, u)}
        onCancel={() => setEditing(null)}
        onDelete={() => deleteReminder(editing.id)}
      />}

      {enriched.length === 0 && !showForm && (
        <div style={{
          padding: 32, textAlign: 'center',
          fontFamily: 'Georgia, serif', fontStyle: 'italic',
          color: '#8B6F47', background: 'rgba(255,255,255,0.4)',
          borderRadius: 14, fontSize: 13,
        }}>
          no reminders yet.<br/>
          <span style={{ fontSize: 11 }}>start with rent. then any meetings this week.</span>
        </div>
      )}

      {enriched.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {enriched.map(r => {
            const cat = REMINDER_CATEGORIES.find(c => c.id === r.category) || REMINDER_CATEGORIES[4];
            const isOverdue = r._daysLeft < 0;
            const isSoon = r._daysLeft >= 0 && r._daysLeft <= 2;
            return (
              <div key={r.id} onClick={() => setEditing(r)} style={{
                background: 'rgba(255,255,255,0.6)',
                borderRadius: 12, padding: 14,
                border: '1.5px solid rgba(58, 40, 32, 0.08)',
                borderLeft: `4px solid ${isOverdue ? '#C0432E' : isSoon ? '#E8A878' : cat.color}`,
                cursor: 'pointer',
                display: 'flex', alignItems: 'center', gap: 12,
              }}>
                <div style={{ fontSize: 24 }}>{cat.emoji}</div>
                <div style={{ flex: 1 }}>
                  <div style={{ fontSize: 14, color: '#3A2820', fontWeight: 600 }}>{r.title}</div>
                  <div style={{ fontSize: 11, color: '#8B6F47', marginTop: 3, fontStyle: 'italic' }}>
                    {r.recurrence === 'monthly' ? `every month, day ${r.dayOfMonth}` :
                     r.recurrence === 'weekly' ? `every ${['sun','mon','tue','wed','thu','fri','sat'][r.dayOfWeek]}` :
                     r._next ? r._next.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : ''}
                  </div>
                  {r.note && <div style={{ fontSize: 11, color: '#8B6F47', marginTop: 3 }}>{r.note}</div>}
                </div>
                <div style={{
                  fontFamily: 'Georgia, serif', fontStyle: 'italic',
                  fontSize: 13, fontWeight: 600,
                  color: isOverdue ? '#C0432E' : isSoon ? '#E8A878' : '#8B6F47',
                  textAlign: 'right',
                  minWidth: 70,
                }}>
                  {daysUntilLabel(r._daysLeft)}
                </div>
              </div>
            );
          })}
        </div>
      )}

      <div style={{ marginTop: 24, padding: '14px 16px', background: 'rgba(125, 91, 166, 0.08)', borderRadius: 12, borderLeft: '3px solid #7D5BA6' }}>
        <div style={{ fontFamily: 'Georgia, serif', fontStyle: 'italic', fontSize: 13, color: '#3A2820', lineHeight: 1.5 }}>
          this app can't send phone notifications. open it once a day — anything due will be on the home screen, with a flag for overdue.
        </div>
      </div>
    </div>
  );
}

function ReminderForm({ initial, onSave, onCancel, onDelete }) {
  const [title, setTitle] = useState(initial?.title || '');
  const [category, setCategory] = useState(initial?.category || 'rent');
  const [recurrence, setRecurrence] = useState(initial?.recurrence || 'monthly');
  const [dayOfMonth, setDayOfMonth] = useState(initial?.dayOfMonth || 5);
  const [dayOfWeek, setDayOfWeek] = useState(initial?.dayOfWeek ?? 1); // Mon default
  const [date, setDate] = useState(initial?.date || todayKey());
  const [note, setNote] = useState(initial?.note || '');

  const save = () => {
    const payload = { title, category, recurrence, note };
    if (recurrence === 'monthly') payload.dayOfMonth = parseInt(dayOfMonth) || 1;
    if (recurrence === 'weekly') payload.dayOfWeek = dayOfWeek;
    if (recurrence === 'once') payload.date = date;
    onSave(payload);
  };

  return (
    <div style={{
      background: 'rgba(58, 40, 32, 0.04)',
      borderRadius: 16, padding: 16, marginBottom: 18,
      border: '1.5px solid rgba(58, 40, 32, 0.1)',
    }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
        <div style={{ fontFamily: 'Georgia, serif', fontStyle: 'italic', fontSize: 15, color: '#3A2820' }}>
          {initial ? 'edit reminder' : 'new reminder'}
        </div>
        <button onClick={onCancel} style={{ background: 'none', border: 'none', color: '#8B6F47', cursor: 'pointer' }}>
          <X size={18} />
        </button>
      </div>

      <input
        value={title}
        onChange={e => setTitle(e.target.value)}
        placeholder="e.g. pay rent · call mom · interview prep"
        style={inputStyle}
      />

      <div style={{ marginTop: 14, marginBottom: 8, fontSize: 12, color: '#8B6F47', fontStyle: 'italic' }}>category:</div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 6, marginBottom: 14 }}>
        {REMINDER_CATEGORIES.map(c => (
          <button key={c.id} onClick={() => setCategory(c.id)} style={{
            padding: '8px 4px',
            background: category === c.id ? c.color : 'rgba(255,255,255,0.7)',
            color: category === c.id ? '#FBF3E2' : '#3A2820',
            border: `1.5px solid ${category === c.id ? c.color : 'rgba(58, 40, 32, 0.15)'}`,
            borderRadius: 10, fontSize: 10, fontFamily: 'inherit', cursor: 'pointer',
            display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 2,
          }}>
            <div style={{ fontSize: 16 }}>{c.emoji}</div>
            <div>{c.label}</div>
          </button>
        ))}
      </div>

      <div style={{ marginBottom: 8, fontSize: 12, color: '#8B6F47', fontStyle: 'italic' }}>when:</div>
      <div style={{ display: 'flex', gap: 6, marginBottom: 12 }}>
        {[
          { id: 'monthly', label: 'every month' },
          { id: 'weekly', label: 'every week' },
          { id: 'once', label: 'one time' },
        ].map(r => (
          <button key={r.id} onClick={() => setRecurrence(r.id)} style={{
            flex: 1, padding: '8px 4px',
            background: recurrence === r.id ? '#3A2820' : 'rgba(255,255,255,0.7)',
            color: recurrence === r.id ? '#FBF3E2' : '#3A2820',
            border: `1.5px solid ${recurrence === r.id ? '#3A2820' : 'rgba(58, 40, 32, 0.15)'}`,
            borderRadius: 10, fontSize: 11, fontFamily: 'inherit', cursor: 'pointer',
          }}>{r.label}</button>
        ))}
      </div>

      {recurrence === 'monthly' && (
        <div>
          <div style={{ fontSize: 11, color: '#8B6F47', marginBottom: 6 }}>day of month (1–28):</div>
          <input
            type="number" min="1" max="28"
            value={dayOfMonth}
            onChange={e => setDayOfMonth(e.target.value)}
            style={inputStyle}
          />
        </div>
      )}

      {recurrence === 'weekly' && (
        <div>
          <div style={{ fontSize: 11, color: '#8B6F47', marginBottom: 6 }}>day of week:</div>
          <div style={{ display: 'flex', gap: 4 }}>
            {['Sun','Mon','Tue','Wed','Thu','Fri','Sat'].map((d, i) => (
              <button key={i} onClick={() => setDayOfWeek(i)} style={{
                flex: 1, padding: '8px 0',
                background: dayOfWeek === i ? '#3D5A80' : 'rgba(255,255,255,0.7)',
                color: dayOfWeek === i ? '#FBF3E2' : '#3A2820',
                border: `1.5px solid ${dayOfWeek === i ? '#3D5A80' : 'rgba(58, 40, 32, 0.15)'}`,
                borderRadius: 8, fontSize: 11, fontFamily: 'inherit', cursor: 'pointer',
              }}>{d}</button>
            ))}
          </div>
        </div>
      )}

      {recurrence === 'once' && (
        <div>
          <div style={{ fontSize: 11, color: '#8B6F47', marginBottom: 6 }}>date:</div>
          <input
            type="date"
            value={date}
            onChange={e => setDate(e.target.value)}
            style={inputStyle}
          />
        </div>
      )}

      <input
        value={note}
        onChange={e => setNote(e.target.value)}
        placeholder="note (optional)"
        style={{ ...inputStyle, marginTop: 12 }}
      />

      <div style={{ display: 'flex', gap: 8, marginTop: 14 }}>
        {onDelete && (
          <button onClick={onDelete} style={{
            padding: '12px 16px',
            background: 'transparent', color: '#C0432E',
            border: '1.5px solid rgba(192, 67, 46, 0.3)',
            borderRadius: 12, fontSize: 13, fontFamily: 'inherit', cursor: 'pointer',
          }}>
            <Trash2 size={14} />
          </button>
        )}
        <button
          onClick={save}
          disabled={!title.trim()}
          style={{
            flex: 1, padding: 13,
            background: title.trim() ? '#3A2820' : 'rgba(58, 40, 32, 0.3)',
            color: '#FBF3E2', border: 'none', borderRadius: 12,
            fontSize: 14, fontWeight: 500, fontFamily: 'inherit',
            cursor: title.trim() ? 'pointer' : 'not-allowed',
          }}>
          {initial ? 'update' : 'add'}
        </button>
      </div>
    </div>
  );
}

// ============================================
// JOBS
// ============================================
const STAGES = [
  { id: 'applied', label: 'applied', color: '#8B6F47' },
  { id: 'screening', label: 'screening', color: '#3D5A80' },
  { id: 'interviewing', label: 'interviewing', color: '#E8A878' },
  { id: 'final', label: 'final round', color: '#7D5BA6' },
  { id: 'offer', label: 'offer', color: '#5B8266' },
  { id: 'accepted', label: 'accepted', color: '#5B8266' },
  { id: 'rejected', label: 'rejected', color: '#C0432E' },
  { id: 'withdrawn', label: 'withdrawn', color: '#8B6F47' },
];

function JobsTab({ jobs, setJobs }) {
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState(null);

  const addJob = (job) => {
    setJobs([...jobs, { id: Date.now(), ...job, lastUpdate: todayKey() }]);
    setShowForm(false);
  };

  const updateJob = (id, updates) => {
    setJobs(jobs.map(j => j.id === id ? { ...j, ...updates, lastUpdate: todayKey() } : j));
    setEditing(null);
  };

  const deleteJob = (id) => {
    setJobs(jobs.filter(j => j.id !== id));
    setEditing(null);
  };

  const active = jobs.filter(j => !['rejected','withdrawn','accepted'].includes(j.stage));
  const closed = jobs.filter(j => ['rejected','withdrawn','accepted'].includes(j.stage));

  // group active by stage
  const stageGroups = {};
  active.forEach(j => {
    if (!stageGroups[j.stage]) stageGroups[j.stage] = [];
    stageGroups[j.stage].push(j);
  });
  const orderedStages = STAGES.filter(s => stageGroups[s.id]);

  return (
    <div>
      <div style={{
        background: 'linear-gradient(135deg, #3D5A80 0%, #5B7CA0 100%)',
        borderRadius: 20, padding: 18, marginTop: 6, marginBottom: 18,
        color: '#FBF3E2',
        border: '1.5px solid rgba(58, 40, 32, 0.1)',
      }}>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 12, textAlign: 'center' }}>
          <div>
            <div style={{ fontFamily: 'Georgia, serif', fontStyle: 'italic', fontSize: 26, fontWeight: 400 }}>{active.length}</div>
            <div style={{ fontSize: 10, opacity: 0.85 }}>active</div>
          </div>
          <div>
            <div style={{ fontFamily: 'Georgia, serif', fontStyle: 'italic', fontSize: 26, fontWeight: 400 }}>
              {jobs.filter(j => ['interviewing','final'].includes(j.stage)).length}
            </div>
            <div style={{ fontSize: 10, opacity: 0.85 }}>in pipeline</div>
          </div>
          <div>
            <div style={{ fontFamily: 'Georgia, serif', fontStyle: 'italic', fontSize: 26, fontWeight: 400 }}>{jobs.length}</div>
            <div style={{ fontSize: 10, opacity: 0.85 }}>total</div>
          </div>
        </div>
      </div>

      <button onClick={() => setShowForm(true)} style={{
        width: '100%', padding: 16,
        background: '#3A2820', color: '#FBF3E2', border: 'none',
        borderRadius: 14, fontSize: 15, fontWeight: 500, fontFamily: 'inherit',
        cursor: 'pointer', marginBottom: 18,
        display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8,
      }}>
        <Plus size={18} /> add application
      </button>

      {showForm && <JobForm onSave={addJob} onCancel={() => setShowForm(false)} />}
      {editing && <JobForm initial={editing} onSave={(u) => updateJob(editing.id, u)} onCancel={() => setEditing(null)} onDelete={() => deleteJob(editing.id)} />}

      {orderedStages.length === 0 && !showForm && (
        <div style={{
          padding: 32, textAlign: 'center',
          fontFamily: 'Georgia, serif', fontStyle: 'italic', color: '#8B6F47',
          background: 'rgba(255,255,255,0.4)', borderRadius: 14, fontSize: 13,
        }}>
          no applications tracked yet.
        </div>
      )}

      {orderedStages.map(s => (
        <div key={s.id} style={{ marginBottom: 20 }}>
          <SectionTitle>{s.label} · {stageGroups[s.id].length}</SectionTitle>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {stageGroups[s.id].map(j => <JobCard key={j.id} job={j} stageColor={s.color} onClick={() => setEditing(j)} />)}
          </div>
        </div>
      ))}

      {closed.length > 0 && (
        <details style={{ marginTop: 24 }}>
          <summary style={{
            fontFamily: 'Georgia, serif', fontStyle: 'italic', fontSize: 13,
            color: '#8B6F47', cursor: 'pointer', padding: '8px 0',
          }}>closed · {closed.length}</summary>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 10 }}>
            {closed.map(j => {
              const s = STAGES.find(x => x.id === j.stage);
              return <JobCard key={j.id} job={j} stageColor={s?.color} dim onClick={() => setEditing(j)} />;
            })}
          </div>
        </details>
      )}
    </div>
  );
}

function JobCard({ job, stageColor, dim, onClick }) {
  return (
    <div onClick={onClick} style={{
      background: 'rgba(255,255,255,0.6)',
      borderRadius: 12, padding: 14,
      border: '1.5px solid rgba(58, 40, 32, 0.08)',
      borderLeft: `4px solid ${stageColor}`,
      cursor: 'pointer',
      opacity: dim ? 0.6 : 1,
    }}>
      <div style={{ fontSize: 14, color: '#3A2820', fontWeight: 600 }}>{job.company}</div>
      <div style={{ fontSize: 12, color: '#8B6F47', marginTop: 2 }}>{job.role}</div>
      {job.note && <div style={{ fontSize: 11, color: '#8B6F47', fontStyle: 'italic', marginTop: 6 }}>next: {job.note}</div>}
      <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 8, fontSize: 10, color: '#8B6F47' }}>
        <span>last update: {dateLabel(job.lastUpdate)}</span>
      </div>
    </div>
  );
}

function JobForm({ initial, onSave, onCancel, onDelete }) {
  const [company, setCompany] = useState(initial?.company || '');
  const [role, setRole] = useState(initial?.role || '');
  const [stage, setStage] = useState(initial?.stage || 'applied');
  const [note, setNote] = useState(initial?.note || '');

  return (
    <div style={{
      background: 'rgba(58, 40, 32, 0.04)',
      borderRadius: 16, padding: 18, marginBottom: 18,
      border: '1.5px solid rgba(58, 40, 32, 0.1)',
    }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
        <div style={{ fontFamily: 'Georgia, serif', fontStyle: 'italic', fontSize: 15, color: '#3A2820' }}>
          {initial ? 'update' : 'new application'}
        </div>
        <button onClick={onCancel} style={{ background: 'none', border: 'none', color: '#8B6F47', cursor: 'pointer' }}>
          <X size={18} />
        </button>
      </div>
      <input value={company} onChange={e => setCompany(e.target.value)} placeholder="company" style={inputStyle} />
      <input value={role} onChange={e => setRole(e.target.value)} placeholder="role" style={{ ...inputStyle, marginTop: 10 }} />
      <div style={{ marginTop: 14, marginBottom: 8, fontSize: 12, color: '#8B6F47', fontStyle: 'italic' }}>stage:</div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 14 }}>
        {STAGES.map(s => (
          <button key={s.id} onClick={() => setStage(s.id)} style={{
            padding: '7px 11px',
            background: stage === s.id ? s.color : 'rgba(255,255,255,0.6)',
            color: stage === s.id ? '#FBF3E2' : '#3A2820',
            border: `1.5px solid ${stage === s.id ? s.color : 'rgba(58, 40, 32, 0.15)'}`,
            borderRadius: 18, fontSize: 11, fontFamily: 'inherit', cursor: 'pointer',
          }}>{s.label}</button>
        ))}
      </div>
      <input value={note} onChange={e => setNote(e.target.value)} placeholder="next step / note" style={inputStyle} />
      <div style={{ display: 'flex', gap: 8, marginTop: 14 }}>
        {onDelete && (
          <button onClick={onDelete} style={{
            padding: '14px 18px',
            background: 'transparent', color: '#C0432E',
            border: '1.5px solid rgba(192, 67, 46, 0.3)',
            borderRadius: 12, fontSize: 13, fontFamily: 'inherit', cursor: 'pointer',
          }}>
            <Trash2 size={14} />
          </button>
        )}
        <button
          onClick={() => company && role && onSave({ company, role, stage, note })}
          disabled={!company || !role}
          style={{
            flex: 1, padding: 14,
            background: (company && role) ? '#3A2820' : 'rgba(58, 40, 32, 0.3)',
            color: '#FBF3E2', border: 'none', borderRadius: 12,
            fontSize: 14, fontWeight: 500, fontFamily: 'inherit',
            cursor: (company && role) ? 'pointer' : 'not-allowed',
          }}>
          {initial ? 'update' : 'add'}
        </button>
      </div>
    </div>
  );
}

// ============================================
// NOTES
// ============================================
function NotesTab({ notes, setNotes }) {
  // notes are stored per-date; show all entries across dates in the date strip
  // but here we let user browse via the header's date nav — current date logic via state
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState(null);
  const [currentDate, setCurrentDate] = useState(todayKey());

  // Show last 7 days picker locally (since the header date nav lives in App.jsx state)
  const day = notes[currentDate] || [];

  const addNote = (text, time) => {
    const entry = { id: Date.now(), text, time };
    setNotes({ ...notes, [currentDate]: [...day, entry] });
    setShowForm(false);
  };

  const updateNote = (id, text, time) => {
    const next = day.map(n => n.id === id ? { ...n, text, time } : n);
    setNotes({ ...notes, [currentDate]: next });
    setEditing(null);
  };

  const deleteNote = (id) => {
    setNotes({ ...notes, [currentDate]: day.filter(n => n.id !== id) });
  };

  const isToday = currentDate === todayKey();

  return (
    <div>
      {/* Local date picker (last 7 days) */}
      <div style={{ display: 'flex', gap: 6, marginTop: 6, marginBottom: 14, overflowX: 'auto', paddingBottom: 4 }}>
        {last7Days().map(d => {
          const [, , dd] = d.split('-');
          const dt = new Date(d.split('-')[0], parseInt(d.split('-')[1])-1, parseInt(d.split('-')[2]));
          const wd = dt.toLocaleDateString('en-IN', { weekday: 'short' }).slice(0,2);
          const active = d === currentDate;
          const hasNotes = (notes[d] || []).length > 0;
          return (
            <button key={d} onClick={() => setCurrentDate(d)}
              style={{
                background: active ? '#7D5BA6' : 'rgba(255,255,255,0.5)',
                color: active ? '#FBF3E2' : '#3A2820',
                border: `1.5px solid ${active ? '#7D5BA6' : 'rgba(58, 40, 32, 0.15)'}`,
                borderRadius: 12, padding: '8px 10px', minWidth: 44, cursor: 'pointer',
                fontFamily: 'inherit', fontSize: 11, fontWeight: 500,
                display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 2,
                position: 'relative',
              }}>
              <span style={{ fontSize: 10, opacity: 0.8 }}>{wd}</span>
              <span style={{ fontSize: 15, fontWeight: 700 }}>{parseInt(dd)}</span>
              {hasNotes && !active && (
                <span style={{
                  position: 'absolute', top: 4, right: 4,
                  width: 6, height: 6, borderRadius: 3, background: '#7D5BA6',
                }} />
              )}
            </button>
          );
        })}
      </div>

      <div style={{
        background: 'linear-gradient(135deg, #7D5BA6 0%, #A899C2 100%)',
        borderRadius: 20, padding: 18, marginBottom: 18,
        color: '#FBF3E2', textAlign: 'center',
        border: '1.5px solid rgba(58, 40, 32, 0.1)',
      }}>
        <div style={{ fontFamily: 'Georgia, serif', fontStyle: 'italic', fontSize: 13, opacity: 0.85 }}>
          {dateLabel(currentDate)}
        </div>
        <div style={{ fontFamily: 'Georgia, serif', fontStyle: 'italic', fontSize: 36, fontWeight: 400, lineHeight: 1, marginTop: 8 }}>
          {day.length}
        </div>
        <div style={{ fontSize: 11, opacity: 0.85, marginTop: 4 }}>
          {day.length === 0 ? 'nothing yet — capture a thought' : day.length === 1 ? 'note' : 'notes'}
        </div>
      </div>

      {isToday && !showForm && !editing && (
        <button onClick={() => setShowForm(true)} style={{
          width: '100%', padding: 14,
          background: '#3A2820', color: '#FBF3E2', border: 'none',
          borderRadius: 14, fontSize: 14, fontWeight: 500, fontFamily: 'inherit',
          cursor: 'pointer', marginBottom: 14,
          display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8,
        }}>
          <StickyNote size={16} /> add a note
        </button>
      )}

      {showForm && (
        <NoteForm
          onSave={addNote}
          onCancel={() => setShowForm(false)}
        />
      )}

      {day.length === 0 && !showForm ? (
        <div style={{
          padding: 32, textAlign: 'center',
          fontFamily: 'Georgia, serif', fontStyle: 'italic', color: '#8B6F47',
          background: 'rgba(255,255,255,0.4)', borderRadius: 14, fontSize: 13,
        }}>
          {isToday ? "nothing captured yet today." : "no notes from this day."}<br/>
          <span style={{ fontSize: 11 }}>random thoughts, ideas, reminders — anything you want to remember.</span>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {day.slice().sort((a, b) => (b.time || '').localeCompare(a.time || '')).map(n => (
            editing === n.id ? (
              <NoteForm
                key={n.id}
                initial={n}
                onSave={(text, time) => updateNote(n.id, text, time)}
                onCancel={() => setEditing(null)}
              />
            ) : (
              <div key={n.id} onClick={() => isToday && setEditing(n.id)} style={{
                background: 'rgba(255, 250, 210, 0.85)',
                borderRadius: 10, padding: 14,
                border: '1.5px solid rgba(232, 168, 120, 0.4)',
                borderLeft: '3px solid #E8A878',
                cursor: isToday ? 'pointer' : 'default',
                boxShadow: '0 1px 3px rgba(58, 40, 32, 0.06)',
              }}>
                <div style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'baseline',
                  marginBottom: 6,
                }}>
                  <div style={{
                    fontFamily: 'Georgia, serif',
                    fontStyle: 'italic',
                    fontSize: 12,
                    color: '#8B6F47',
                    fontWeight: 600,
                  }}>{n.time}</div>
                  {isToday && (
                    <div style={{ display: 'flex', gap: 4 }}>
                      <button onClick={(ev) => { ev.stopPropagation(); setEditing(n.id); }} style={{
                        background: 'none', border: 'none', color: '#8B6F47',
                        cursor: 'pointer', padding: 2, opacity: 0.5,
                      }}>
                        <Pencil size={11} />
                      </button>
                      <button onClick={(ev) => { ev.stopPropagation(); deleteNote(n.id); }} style={{
                        background: 'none', border: 'none', color: '#8B6F47',
                        cursor: 'pointer', padding: 2, opacity: 0.5,
                      }}>
                        <Trash2 size={11} />
                      </button>
                    </div>
                  )}
                </div>
                <div style={{
                  fontSize: 13.5,
                  color: '#3A2820',
                  lineHeight: 1.5,
                  whiteSpace: 'pre-wrap',
                  wordBreak: 'break-word',
                }}>{n.text}</div>
              </div>
            )
          ))}
        </div>
      )}

      <div style={{
        marginTop: 20,
        padding: '12px 14px',
        background: 'rgba(125, 91, 166, 0.08)',
        borderRadius: 10,
        fontSize: 11,
        color: '#8B6F47',
        fontStyle: 'italic',
        lineHeight: 1.5,
        borderLeft: '3px solid #7D5BA6',
      }}>
        tap any note to edit. these are sticky-note style — quick captures, not a journal.
      </div>
    </div>
  );
}

function NoteForm({ initial, onSave, onCancel }) {
  const nowTime = () => {
    const d = new Date();
    return `${String(d.getHours()).padStart(2,'0')}:${String(d.getMinutes()).padStart(2,'0')}`;
  };
  const [text, setText] = useState(initial?.text || '');
  const [time, setTime] = useState(initial?.time || nowTime());

  return (
    <div style={{
      background: 'rgba(255, 250, 210, 0.85)',
      borderRadius: 12, padding: 14, marginBottom: 14,
      border: '1.5px solid #E8A878',
      borderLeft: '3px solid #E8A878',
    }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
        <input
          type="time"
          value={time}
          onChange={e => setTime(e.target.value)}
          style={{
            background: 'rgba(255,255,255,0.6)',
            border: '1.5px solid rgba(58, 40, 32, 0.15)',
            borderRadius: 8, padding: '6px 10px',
            fontFamily: 'inherit', fontSize: 12, color: '#3A2820',
            outline: 'none',
          }}
        />
        <button onClick={onCancel} style={{ background: 'none', border: 'none', color: '#8B6F47', cursor: 'pointer' }}>
          <X size={16} />
        </button>
      </div>
      <textarea
        value={text}
        onChange={e => setText(e.target.value)}
        placeholder="what's on your mind?"
        autoFocus
        rows={4}
        style={{
          width: '100%',
          background: 'rgba(255,255,255,0.5)',
          border: '1.5px solid rgba(58, 40, 32, 0.15)',
          borderRadius: 8,
          padding: 10,
          fontFamily: 'inherit',
          fontSize: 13,
          color: '#3A2820',
          outline: 'none',
          resize: 'vertical',
          lineHeight: 1.5,
          boxSizing: 'border-box',
        }}
      />
      <button
        onClick={() => text.trim() && onSave(text.trim(), time)}
        disabled={!text.trim()}
        style={{
          width: '100%', padding: 12, marginTop: 10,
          background: text.trim() ? '#3A2820' : 'rgba(58, 40, 32, 0.3)',
          color: '#FBF3E2', border: 'none', borderRadius: 10,
          fontSize: 13, fontWeight: 500, fontFamily: 'inherit',
          cursor: text.trim() ? 'pointer' : 'not-allowed',
        }}>
        {initial ? 'update' : 'save'}
      </button>
    </div>
  );
}

// ============================================
// RECEIVABLES — money owed & owing
// ============================================
function ReceivablesTab({ receivables, setReceivables }) {
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState(null);

  const active = receivables.filter(r => !r.settled);
  const settled = receivables.filter(r => r.settled);

  const owedToMe = active.filter(r => r.direction === 'owed_to_me');
  const iOwe = active.filter(r => r.direction === 'i_owe');

  const totalOwedToMe = owedToMe.reduce((s, r) => s + r.amount, 0);
  const totalIOwe = iOwe.reduce((s, r) => s + r.amount, 0);
  const net = totalOwedToMe - totalIOwe;

  const addEntry = (entry) => {
    setReceivables([...receivables, { id: Date.now(), date: todayKey(), settled: false, ...entry }]);
    setShowForm(false);
  };

  const updateEntry = (id, updates) => {
    setReceivables(receivables.map(r => r.id === id ? { ...r, ...updates } : r));
    setEditing(null);
  };

  const toggleSettled = (id) => {
    setReceivables(receivables.map(r => r.id === id ? { ...r, settled: !r.settled } : r));
  };

  const deleteEntry = (id) => {
    setReceivables(receivables.filter(r => r.id !== id));
    setEditing(null);
  };

  return (
    <div>
      {/* Net summary card */}
      <div style={{
        background: net > 0
          ? 'linear-gradient(135deg, #5B8266 0%, #8AB07A 100%)'
          : net < 0
            ? 'linear-gradient(135deg, #C0432E 0%, #E8A878 100%)'
            : 'linear-gradient(135deg, #8B6F47 0%, #A89270 100%)',
        borderRadius: 20, padding: 20, marginTop: 6, marginBottom: 18,
        color: '#FBF3E2', textAlign: 'center',
        border: '1.5px solid rgba(58, 40, 32, 0.1)',
      }}>
        <div style={{ fontFamily: 'Georgia, serif', fontStyle: 'italic', fontSize: 13, opacity: 0.85 }}>
          net position
        </div>
        <div style={{ fontFamily: 'Georgia, serif', fontStyle: 'italic', fontSize: 40, fontWeight: 400, lineHeight: 1, marginTop: 6 }}>
          {net >= 0 ? '+' : '−'}₹{Math.abs(net).toLocaleString('en-IN')}
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-around', marginTop: 14, gap: 14 }}>
          <div style={{ textAlign: 'center', flex: 1 }}>
            <div style={{ fontSize: 10, opacity: 0.75 }}>owed to you</div>
            <div style={{ fontFamily: 'Georgia, serif', fontStyle: 'italic', fontSize: 18, fontWeight: 500 }}>
              ₹{totalOwedToMe.toLocaleString('en-IN')}
            </div>
          </div>
          <div style={{ width: 1, background: 'rgba(255,255,255,0.3)' }} />
          <div style={{ textAlign: 'center', flex: 1 }}>
            <div style={{ fontSize: 10, opacity: 0.75 }}>you owe</div>
            <div style={{ fontFamily: 'Georgia, serif', fontStyle: 'italic', fontSize: 18, fontWeight: 500 }}>
              ₹{totalIOwe.toLocaleString('en-IN')}
            </div>
          </div>
        </div>
      </div>

      <button onClick={() => setShowForm(true)} style={{
        width: '100%', padding: 14,
        background: '#3A2820', color: '#FBF3E2', border: 'none',
        borderRadius: 14, fontSize: 14, fontWeight: 500, fontFamily: 'inherit',
        cursor: 'pointer', marginBottom: 16,
        display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8,
      }}>
        <Plus size={16} /> log a debt
      </button>

      {showForm && <ReceivableForm onSave={addEntry} onCancel={() => setShowForm(false)} />}
      {editing && <ReceivableForm
        initial={editing}
        onSave={(updates) => updateEntry(editing.id, updates)}
        onCancel={() => setEditing(null)}
        onDelete={() => deleteEntry(editing.id)}
      />}

      {/* Owed to me */}
      {owedToMe.length > 0 && (
        <>
          <SectionTitle>they owe you · {owedToMe.length}</SectionTitle>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 18 }}>
            {owedToMe.map(r => (
              <ReceivableCard
                key={r.id}
                entry={r}
                onEdit={() => setEditing(r)}
                onToggleSettled={() => toggleSettled(r.id)}
                color="#5B8266"
              />
            ))}
          </div>
        </>
      )}

      {/* I owe */}
      {iOwe.length > 0 && (
        <>
          <SectionTitle>you owe them · {iOwe.length}</SectionTitle>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 18 }}>
            {iOwe.map(r => (
              <ReceivableCard
                key={r.id}
                entry={r}
                onEdit={() => setEditing(r)}
                onToggleSettled={() => toggleSettled(r.id)}
                color="#C0432E"
              />
            ))}
          </div>
        </>
      )}

      {active.length === 0 && !showForm && (
        <div style={{
          padding: 32, textAlign: 'center',
          fontFamily: 'Georgia, serif', fontStyle: 'italic', color: '#8B6F47',
          background: 'rgba(255,255,255,0.4)', borderRadius: 14, fontSize: 13,
        }}>
          nothing tracked yet.<br/>
          <span style={{ fontSize: 11 }}>when someone owes you (or you owe them) — log it here.</span>
        </div>
      )}

      {settled.length > 0 && (
        <details style={{ marginTop: 18 }}>
          <summary style={{
            fontFamily: 'Georgia, serif', fontStyle: 'italic', fontSize: 13,
            color: '#8B6F47', cursor: 'pointer', padding: '8px 0',
          }}>settled · {settled.length}</summary>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 10 }}>
            {settled.map(r => (
              <ReceivableCard
                key={r.id}
                entry={r}
                onEdit={() => setEditing(r)}
                onToggleSettled={() => toggleSettled(r.id)}
                color="#8B6F47"
                dim
              />
            ))}
          </div>
        </details>
      )}

      <div style={{
        marginTop: 20, padding: '12px 14px',
        background: 'rgba(125, 91, 166, 0.08)',
        borderRadius: 10, fontSize: 11, color: '#8B6F47',
        fontStyle: 'italic', lineHeight: 1.5,
        borderLeft: '3px solid #7D5BA6',
      }}>
        tap a card to edit. tap the checkbox to mark settled. settled debts get archived but never deleted.
      </div>
    </div>
  );
}

function ReceivableCard({ entry, onEdit, onToggleSettled, color, dim }) {
  return (
    <div style={{
      background: 'rgba(255,255,255,0.6)',
      borderRadius: 12, padding: 14,
      border: '1.5px solid rgba(58, 40, 32, 0.08)',
      borderLeft: `4px solid ${color}`,
      display: 'flex', alignItems: 'center', gap: 12,
      opacity: dim ? 0.55 : 1,
      cursor: 'pointer',
    }} onClick={onEdit}>
      <button
        onClick={(e) => { e.stopPropagation(); onToggleSettled(); }}
        style={{
          width: 24, height: 24, borderRadius: 6,
          border: `2px solid ${entry.settled ? color : 'rgba(58, 40, 32, 0.3)'}`,
          background: entry.settled ? color : 'transparent',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          cursor: 'pointer', padding: 0, flexShrink: 0,
        }}>
        {entry.settled && <Check size={14} color="#FBF3E2" strokeWidth={3} />}
      </button>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{
          fontSize: 14, color: '#3A2820', fontWeight: 600,
          textDecoration: entry.settled ? 'line-through' : 'none',
        }}>
          {entry.person}
        </div>
        {entry.note && (
          <div style={{
            fontSize: 11, color: '#8B6F47', fontStyle: 'italic',
            marginTop: 2, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
          }}>{entry.note}</div>
        )}
        <div style={{ fontSize: 10, color: '#A89270', marginTop: 2 }}>
          since {entry.date && dateLabel(entry.date)}
        </div>
      </div>
      <div style={{
        fontFamily: 'Georgia, serif', fontStyle: 'italic',
        fontSize: 18, fontWeight: 500, color,
        whiteSpace: 'nowrap',
        textDecoration: entry.settled ? 'line-through' : 'none',
      }}>
        ₹{entry.amount.toLocaleString('en-IN')}
      </div>
    </div>
  );
}

function ReceivableForm({ initial, onSave, onCancel, onDelete }) {
  const [person, setPerson] = useState(initial?.person || '');
  const [amount, setAmount] = useState(initial?.amount ? String(initial.amount) : '');
  const [direction, setDirection] = useState(initial?.direction || 'owed_to_me');
  const [note, setNote] = useState(initial?.note || '');

  return (
    <div style={{
      background: 'rgba(58, 40, 32, 0.04)',
      borderRadius: 16, padding: 16, marginBottom: 18,
      border: '1.5px solid rgba(58, 40, 32, 0.1)',
    }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
        <div style={{ fontFamily: 'Georgia, serif', fontStyle: 'italic', fontSize: 15, color: '#3A2820' }}>
          {initial ? 'edit' : 'log a debt'}
        </div>
        <button onClick={onCancel} style={{ background: 'none', border: 'none', color: '#8B6F47', cursor: 'pointer' }}>
          <X size={18} />
        </button>
      </div>

      <div style={{ marginBottom: 10, fontSize: 12, color: '#8B6F47', fontStyle: 'italic' }}>direction:</div>
      <div style={{ display: 'flex', gap: 6, marginBottom: 14 }}>
        <button onClick={() => setDirection('owed_to_me')} style={{
          flex: 1, padding: '10px 6px',
          background: direction === 'owed_to_me' ? '#5B8266' : 'rgba(255,255,255,0.7)',
          color: direction === 'owed_to_me' ? '#FBF3E2' : '#3A2820',
          border: `1.5px solid ${direction === 'owed_to_me' ? '#5B8266' : 'rgba(58, 40, 32, 0.15)'}`,
          borderRadius: 10, fontSize: 12, fontFamily: 'inherit', cursor: 'pointer',
        }}>they owe you</button>
        <button onClick={() => setDirection('i_owe')} style={{
          flex: 1, padding: '10px 6px',
          background: direction === 'i_owe' ? '#C0432E' : 'rgba(255,255,255,0.7)',
          color: direction === 'i_owe' ? '#FBF3E2' : '#3A2820',
          border: `1.5px solid ${direction === 'i_owe' ? '#C0432E' : 'rgba(58, 40, 32, 0.15)'}`,
          borderRadius: 10, fontSize: 12, fontFamily: 'inherit', cursor: 'pointer',
        }}>you owe them</button>
      </div>

      <input
        value={person}
        onChange={e => setPerson(e.target.value)}
        placeholder="who? e.g. Kinshuk, Krishna, Maa"
        style={inputStyle}
      />
      <input
        value={amount}
        onChange={e => setAmount(e.target.value.replace(/\D/g, ''))}
        placeholder="amount (₹)"
        inputMode="numeric"
        style={{ ...inputStyle, marginTop: 10 }}
      />
      <input
        value={note}
        onChange={e => setNote(e.target.value)}
        placeholder="for what? e.g. Goa trip, Viceroy outing"
        style={{ ...inputStyle, marginTop: 10 }}
      />

      <div style={{ display: 'flex', gap: 8, marginTop: 14 }}>
        {onDelete && (
          <button onClick={onDelete} style={{
            padding: '12px 16px',
            background: 'transparent', color: '#C0432E',
            border: '1.5px solid rgba(192, 67, 46, 0.3)',
            borderRadius: 12, fontSize: 13, fontFamily: 'inherit', cursor: 'pointer',
          }}>
            <Trash2 size={14} />
          </button>
        )}
        <button
          onClick={() => person.trim() && amount && onSave({
            person: person.trim(),
            amount: parseInt(amount),
            direction,
            note: note.trim(),
          })}
          disabled={!person.trim() || !amount}
          style={{
            flex: 1, padding: 13,
            background: (person.trim() && amount) ? '#3A2820' : 'rgba(58, 40, 32, 0.3)',
            color: '#FBF3E2', border: 'none', borderRadius: 12,
            fontSize: 14, fontWeight: 500, fontFamily: 'inherit',
            cursor: (person.trim() && amount) ? 'pointer' : 'not-allowed',
          }}>
          {initial ? 'update' : 'add'}
        </button>
      </div>
    </div>
  );
}

// ============================================
// BOTTOM NAV
// ============================================
function BottomNav({ tab, setTab }) {
  const tabs = [
    { id: 'home', label: 'home', icon: TrendingUp },
    { id: 'smoke', label: 'smoke', icon: Cigarette },
    { id: 'meals', label: 'meals', icon: UtensilsCrossed },
    { id: 'money', label: 'money', icon: Wallet },
    { id: 'owed', label: 'owed', icon: ArrowLeftRight },
    { id: 'habits', label: 'plans', icon: Target },
    { id: 'notes', label: 'notes', icon: StickyNote },
    { id: 'jobs', label: 'jobs', icon: Briefcase },
  ];
  return (
    <nav style={{
      position: 'fixed',
      bottom: 0,
      left: '50%',
      transform: 'translateX(-50%)',
      maxWidth: 480,
      width: '100%',
      background: '#FBF3E2',
      borderTop: '1px solid rgba(58, 40, 32, 0.1)',
      padding: '6px 2px 12px',
      display: 'flex',
      justifyContent: 'space-around',
      boxShadow: '0 -4px 20px rgba(58, 40, 32, 0.06)',
      zIndex: 50,
    }}>
      {tabs.map(t => {
        const Icon = t.icon;
        const active = tab === t.id;
        return (
          <button key={t.id} onClick={() => setTab(t.id)} style={{
            flex: 1,
            background: 'none',
            border: 'none',
            padding: '6px 2px',
            cursor: 'pointer',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: 2,
            color: active ? '#C0432E' : '#8B6F47',
            fontFamily: 'inherit',
            transition: 'color 0.15s',
            minWidth: 0,
          }}>
            <Icon size={17} strokeWidth={active ? 2.2 : 1.7} />
            <span style={{
              fontSize: 9,
              fontWeight: active ? 600 : 400,
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              maxWidth: '100%',
            }}>{t.label}</span>
          </button>
        );
      })}
    </nav>
  );
}
