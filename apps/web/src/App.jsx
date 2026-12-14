import { useEffect, useMemo, useState } from 'react';
import {
  ArrowDownLeft, ArrowUpRight, Bell, ChevronDown, CircleHelp, LayoutDashboard,
  LogOut, Plus, Search, Settings, ShieldCheck, Sparkles, Wallet, X
} from 'lucide-react';
import {
  Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis
} from 'recharts';

const budgetColors = ['#426d5a', '#d19463', '#9384c2', '#d2ad54'];

const money = (amount) => new Intl.NumberFormat('en-US', {
  style: 'currency', currency: 'USD', maximumFractionDigits: 2
}).format(amount);

function App() {
  const [token, setToken] = useState(localStorage.getItem('fintrack-token') || '');
  const [user, setUser] = useState(JSON.parse(localStorage.getItem('fintrack-user') || 'null'));
  const [transactions, setTransactions] = useState([]);
  const [analytics, setAnalytics] = useState(null);
  const [budgets, setBudgets] = useState([]);
  const [active, setActive] = useState('Overview');
  const [modal, setModal] = useState(false);
  const [notice, setNotice] = useState('');
  const [authMode, setAuthMode] = useState('login');
  const [form, setForm] = useState({ name: '', email: '', password: '' });
  const [entry, setEntry] = useState({ amount: '', type: 'expense', category: 'Groceries', description: '' });
  const [budgetEntry, setBudgetEntry] = useState({ category: 'Groceries', amount: '', month: new Date().toISOString().slice(0, 7) });
  const [apiError, setApiError] = useState('');

  useEffect(() => {
    if (!token) return;
    Promise.all([
      fetch('/api/transactions', { headers: { Authorization: `Bearer ${token}` } }),
      fetch('/api/analytics/monthly', { headers: { Authorization: `Bearer ${token}` } }),
      fetch('/api/budgets', { headers: { Authorization: `Bearer ${token}` } })
    ]).then(async ([txResponse, analyticsResponse, budgetsResponse]) => {
      if ([txResponse, analyticsResponse, budgetsResponse].some((response) => response.status === 401)) {
        logout();
        return;
      }
      if (!txResponse.ok || !analyticsResponse.ok || !budgetsResponse.ok) throw new Error('Could not load your account data.');
      const [txData, analyticsData, budgetsData] = await Promise.all([
        txResponse.json(), analyticsResponse.json(), budgetsResponse.json()
      ]);
      setAnalytics(analyticsData);
      setTransactions(txData.transactions.map((tx) => ({
        ...tx, name: tx.description || tx.category, date: new Date(tx.occurred_on).toLocaleDateString(),
        amount: Number(tx.amount) * (tx.type === 'expense' ? -1 : 1), icon: tx.category[0]?.toUpperCase() || '•', tone: 'green'
      })));
      const categorySpending = new Map(analyticsData.categories.map((item) => [item.category, Number(item.total)]));
      setBudgets(budgetsData.budgets.map((item, index) => ({
        name: item.category, spent: categorySpending.get(item.category) || 0,
        limit: Number(item.amount), color: budgetColors[index % budgetColors.length], icon: item.category[0]?.toUpperCase() || '◇'
      })));
    }).catch((error) => setApiError(error.message));
  }, [token]);

  const totals = useMemo(() => {
    if (analytics) return { expenses: Number(analytics.expenses), income: Number(analytics.income) };
    const entries = transactions.filter((item) => typeof item.amount === 'number');
    const expenses = entries.filter((item) => item.amount < 0).reduce((sum, item) => sum + Math.abs(item.amount), 0);
    const income = entries.filter((item) => item.amount > 0).reduce((sum, item) => sum + item.amount, 0);
    return { expenses, income };
  }, [analytics, transactions]);
  const dateLabel = new Date().toLocaleDateString('en-US', {
    weekday: 'long', month: 'long', day: 'numeric', year: 'numeric'
  }).toUpperCase();

  async function authenticate(event) {
    event.preventDefault();
    setApiError('');
    try {
      const response = await fetch(`/api/auth/${authMode === 'login' ? 'login' : 'register'}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(form)
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Authentication failed.');
      if (authMode === 'register') {
        setNotice('Account created. Sign in to view your personal dashboard.');
        setAuthMode('login');
        return;
      }
      localStorage.setItem('fintrack-token', data.token);
      localStorage.setItem('fintrack-user', JSON.stringify(data.user));
      setToken(data.token);
      setUser(data.user);
    } catch (error) {
      setApiError(error.message);
    }
  }

  function logout() {
    localStorage.removeItem('fintrack-token');
    localStorage.removeItem('fintrack-user');
    setToken('');
    setUser(null);
  }

  async function addTransaction(event) {
    event.preventDefault();
    setApiError('');
    if (!token) {
      setTransactions((items) => [{
        id: Date.now(), name: entry.description || entry.category, category: entry.category,
        date: 'Just now', amount: Number(entry.amount) * (entry.type === 'expense' ? -1 : 1),
        icon: entry.category[0], tone: 'green'
      }, ...items]);
      setModal(false);
      setNotice('Added to this preview. Sign in to save transactions to your account.');
      return;
    }
    try {
      const response = await fetch('/api/transactions', {
        method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify(entry)
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Could not save this transaction.');
      const tx = data.transaction;
      setTransactions((items) => [{
        id: tx.id, name: tx.description || tx.category, category: tx.category, date: 'Just now',
        amount: Number(tx.amount) * (tx.type === 'expense' ? -1 : 1), icon: tx.category[0], tone: 'green'
      }, ...items]);
      setModal(false);
      setEntry({ amount: '', type: 'expense', category: 'Groceries', description: '' });
      setNotice('Transaction added.');
      try {
        const analyticsResponse = await fetch('/api/analytics/monthly', {
          headers: { Authorization: `Bearer ${token}` }
        });
        if (!analyticsResponse.ok) throw new Error('Analytics refresh failed');
        const updatedAnalytics = await analyticsResponse.json();
        setAnalytics(updatedAnalytics);
        const categorySpending = new Map(updatedAnalytics.categories.map((item) => [item.category, Number(item.total)]));
        setBudgets((items) => items.map((item) => ({
          ...item, spent: categorySpending.get(item.name) || 0
        })));
      } catch {
        setNotice('Transaction saved. Reload the page to refresh your analytics.');
      }
    } catch (error) {
      setApiError(error.message);
    }
  }

  async function addBudget(event) {
    event.preventDefault();
    setApiError('');
    try {
      const response = await fetch('/api/budgets', {
        method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify(budgetEntry)
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Could not save this budget.');
      setBudgets((items) => {
        const updated = {
          name: data.budget.category,
          spent: Number(analytics?.categories.find((item) => item.category === data.budget.category)?.total || 0),
          limit: Number(data.budget.amount),
          color: items.find((item) => item.name === data.budget.category)?.color || budgetColors[items.length % budgetColors.length],
          icon: data.budget.category[0]?.toUpperCase() || '◇'
        };
        return [...items.filter((item) => item.name !== updated.name), updated];
      });
      setModal(false);
      setNotice('Budget saved.');
    } catch (error) {
      setApiError(error.message);
    }
  }

  if (!token) return <AuthPage form={form} setForm={setForm} mode={authMode} setMode={setAuthMode}
    onSubmit={authenticate} error={apiError} notice={notice} />;

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <a className="brand" href="#"><span className="brand-mark"><Wallet size={19} /></span> fintrack<span className="brand-period">.</span></a>
        <div className="workspace-label">WORKSPACE</div>
        <button className="workspace"><span className="workspace-avatar">S</span><span><b>Personal</b><small>Free plan</small></span><ChevronDown size={15} /></button>
        <div className="nav-label">MENU</div>
        <nav className="nav-list">
          {[['Overview', LayoutDashboard], ['Transactions', ArrowDownLeft], ['Budgets', Wallet]].map(([label, Icon]) =>
            <button key={label} className={`nav-item ${active === label ? 'selected' : ''}`} onClick={() => setActive(label)}>
              <Icon size={18} strokeWidth={1.8} /><span>{label}</span>{label === 'Budgets' && <span className="nav-count">4</span>}
            </button>
          )}
        </nav>
        <div className="sidebar-bottom">
          <div className="upgrade-card"><span className="upgrade-icon"><Sparkles size={16} /></span><b>Make money make sense.</b><p>Get more insights with FinTrack Pro.</p><button onClick={() => setNotice('Pro plans are coming soon.')}>Explore Pro <ArrowUpRight size={14} /></button></div>
          <button className="nav-item"><CircleHelp size={18} /><span>Help & support</span></button>
          <button className="nav-item"><Settings size={18} /><span>Settings</span></button>
          <div className="profile">
            <div className="profile-avatar">{user?.name?.[0]?.toUpperCase() || 'S'}</div>
            <div className="profile-copy"><b>{user?.name || 'Sam Rivera'}</b><small>{user?.email || 'sam@email.com'}</small></div>
            <button aria-label="Sign out" onClick={logout}><LogOut size={17} /></button>
          </div>
        </div>
      </aside>

      <main className="main-content">
        <header className="topbar">
          <div className="breadcrumb">Personal <span>/</span> <b>{active}</b></div>
          <div className="top-actions"><button className="icon-btn" aria-label="Search"><Search size={18} /></button><button className="icon-btn notification" aria-label="Notifications"><Bell size={18} /><i /></button><div className="top-avatar">{user?.name?.[0]?.toUpperCase() || 'S'}</div></div>
        </header>
        <div className="content-wrap">
          <div className="welcome-row">
            <div><p className="eyebrow">{dateLabel} <span className="sun">✳</span></p><h1>Good morning, {user?.name?.split(' ')[0] || 'Sam'} <span className="wave">✦</span></h1><p className="subtitle">Here's what's happening with your money.</p></div>
            <div className="welcome-buttons"><button className="secondary-button"><span className="range-dot" /> This month <ChevronDown size={15} /></button><button className="primary-button" onClick={() => setModal('transaction')}><Plus size={17} /> Add transaction</button></div>
          </div>
          {apiError && <div className="error-banner">{apiError}</div>}
          {notice && <div className="notice-banner">{notice}<button onClick={() => setNotice('')}><X size={15} /></button></div>}

          <section className="stats-grid">
            <article className="stat-card balance-card"><div className="stat-head"><span>Monthly net</span><span className="stat-icon mint"><Wallet size={17} /></span></div><div className="stat-value">{money(totals.income - totals.expenses)}</div><div className="stat-foot"><span className="trend positive">{analytics?.month || 'This month'}</span><span>income less expenses</span><span className="more">···</span></div><div className="balance-spark"><svg viewBox="0 0 170 46" preserveAspectRatio="none"><path d="M0 35 C20 32 19 24 37 29 S62 38 78 21 S100 31 116 16 S136 19 146 12 S159 14 170 4" /></svg></div></article>
            <article className="stat-card"><div className="stat-head"><span>Income</span><span className="stat-icon pale-green"><ArrowDownLeft size={17} /></span></div><div className="stat-value">{money(totals.income)}</div><div className="stat-foot"><span className="trend positive">{analytics?.month || 'This month'}</span><span>monthly total</span><span className="mini-bars green-bars"><i /><i /><i /><i /><i /><i /><i /></span></div></article>
            <article className="stat-card"><div className="stat-head"><span>Expenses</span><span className="stat-icon pale-orange"><ArrowUpRight size={17} /></span></div><div className="stat-value">{money(totals.expenses)}</div><div className="stat-foot"><span className="trend positive">{analytics?.month || 'This month'}</span><span>monthly total</span><span className="mini-bars orange-bars"><i /><i /><i /><i /><i /><i /><i /></span></div></article>
            <article className="stat-card"><div className="stat-head"><span>Savings rate</span><span className="stat-icon pale-purple"><Sparkles size={16} /></span></div><div className="stat-value">{totals.income ? Math.round((1 - totals.expenses / totals.income) * 100) : 0}<span className="percent">%</span></div><div className="stat-foot"><span className="trend positive">{analytics?.month || 'This month'}</span><span>income saved</span><span className="goal-ring"><b>{totals.income ? Math.max(0, Math.round((1 - totals.expenses / totals.income) * 100)) : 0}</b></span></div></article>
          </section>

          <section className="middle-grid">
            <article className="panel spending-panel"><div className="panel-head"><div><h2>Spending overview</h2><p>Daily income and expenses this month</p></div><span className="select-button">{analytics?.month || 'This month'}</span></div><div className="chart-legend"><span><i className="legend-income" /> Income</span><span><i className="legend-expense" /> Expenses</span><b>Net cash flow <strong>{money(totals.income - totals.expenses)}</strong></b></div><div className="chart"><ResponsiveContainer width="100%" height="100%"><AreaChart data={analytics?.daily || []} margin={{ top: 8, right: 3, left: -20, bottom: 0 }}><defs><linearGradient id="incomeFill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#638b72" stopOpacity={0.17} /><stop offset="95%" stopColor="#638b72" stopOpacity={0} /></linearGradient><linearGradient id="expenseFill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#db9b6b" stopOpacity={0.15} /><stop offset="95%" stopColor="#db9b6b" stopOpacity={0} /></linearGradient></defs><CartesianGrid vertical={false} stroke="#eceeea" strokeDasharray="3 5" /><XAxis dataKey="day" axisLine={false} tickLine={false} tick={{ fill: '#9a9f99', fontSize: 11 }} dy={9} /><YAxis axisLine={false} tickLine={false} tickFormatter={(value) => `$${value}`} tick={{ fill: '#9a9f99', fontSize: 10 }} /><Tooltip formatter={(value) => money(Number(value))} /><Area type="monotone" dataKey="income" stroke="#688975" strokeWidth={2} fill="url(#incomeFill)" /><Area type="monotone" dataKey="expenses" stroke="#da9c6f" strokeWidth={2} fill="url(#expenseFill)" /></AreaChart></ResponsiveContainer></div></article>
            <article className="panel budget-panel"><div className="panel-head"><div><h2>Budget goals</h2><p>Monthly spending limits</p></div><button className="primary-button" onClick={() => setModal('budget')}><Plus size={14} /> Add budget</button></div><div className="budget-total"><div><strong>{money(budgets.reduce((sum, item) => sum + item.spent, 0))}</strong><span> of {money(budgets.reduce((sum, item) => sum + item.limit, 0))}</span></div><div className="budget-pct">{budgets.length ? Math.round(budgets.reduce((sum, item) => sum + item.spent, 0) / budgets.reduce((sum, item) => sum + item.limit, 0) * 100) : 0}% used</div></div><div className="budget-progress"><i style={{ width: `${budgets.length ? Math.min(100, budgets.reduce((sum, item) => sum + item.spent, 0) / budgets.reduce((sum, item) => sum + item.limit, 0) * 100) : 0}%` }} /></div><div className="budget-list">{budgets.length ? budgets.map((item) => <div className="budget-row" key={item.name}><span className="budget-symbol" style={{ color: item.color, background: `${item.color}15` }}>{item.icon}</span><div className="budget-detail"><div className="budget-name"><b>{item.name}</b><span>{money(item.spent)} <i>/ {money(item.limit)}</i></span></div><div className="thin-progress"><i style={{ width: `${Math.min(100, item.spent / item.limit * 100)}%`, background: item.color }} /></div></div></div>) : <p className="empty-budgets">Set a monthly budget to keep spending on track.</p>}</div><button className="view-budgets" onClick={() => setActive('Budgets')}>View all budgets <ArrowUpRight size={14} /></button></article>
          </section>

          <section className="panel transactions-panel"><div className="panel-head"><div><h2>Recent transactions</h2><p>Your latest money moves</p></div><button className="view-all" onClick={() => setActive('Transactions')}>View all transactions <ArrowUpRight size={14} /></button></div><div className="transaction-table"><div className="table-header"><span>TRANSACTION</span><span>CATEGORY</span><span>DATE</span><span>AMOUNT</span><span /></div>{transactions.slice(0, 5).map((transaction) => <div className="transaction-row" key={transaction.id}><div className="transaction-name"><span className={`merchant-icon ${transaction.tone}`}>{transaction.icon}</span><b>{transaction.name}</b></div><span className="category-pill">{transaction.category}</span><span className="transaction-date">{transaction.date}</span><b className={`transaction-amount ${transaction.amount > 0 ? 'income-amount' : ''}`}>{transaction.amount > 0 ? '+' : '−'}{money(Math.abs(transaction.amount))}</b><button className="row-menu">···</button></div>)}</div></section>
          <footer className="footer"><span>© 2025 FinTrack, Inc.</span><span><ShieldCheck size={14} /> Your data is encrypted and secure</span><span>Made for a healthier relationship with money <span className="heart">♥</span></span></footer>
        </div>
      </main>
      {modal && <div className="modal-backdrop" onClick={(event) => event.target === event.currentTarget && setModal(false)}><form className="transaction-modal" onSubmit={modal === 'budget' ? addBudget : addTransaction}><div className="modal-head"><div><h2>{modal === 'budget' ? 'Set a monthly budget' : 'Add transaction'}</h2><p>{modal === 'budget' ? 'Choose a category and monthly limit.' : 'Keep your finances up to date.'}</p></div><button type="button" className="icon-btn" onClick={() => setModal(false)}><X size={18} /></button></div>{apiError && <div className="error-banner">{apiError}</div>}{modal === 'budget' ? <><label>Category<select value={budgetEntry.category} onChange={(event) => setBudgetEntry({ ...budgetEntry, category: event.target.value })}><option>Groceries</option><option>Dining</option><option>Transport</option><option>Shopping</option><option>Housing</option><option>Entertainment</option><option>Other</option></select></label><label>Monthly limit<input required type="number" min="0.01" step="0.01" value={budgetEntry.amount} onChange={(event) => setBudgetEntry({ ...budgetEntry, amount: event.target.value })} placeholder="0.00" /></label><button className="primary-button submit-button" type="submit"><Plus size={16} /> Save budget</button></> : <><label>Type<select value={entry.type} onChange={(event) => setEntry({ ...entry, type: event.target.value })}><option value="expense">Expense</option><option value="income">Income</option></select></label><label>Amount<input required type="number" min="0.01" step="0.01" value={entry.amount} onChange={(event) => setEntry({ ...entry, amount: event.target.value })} placeholder="0.00" /></label><label>Category<select value={entry.category} onChange={(event) => setEntry({ ...entry, category: event.target.value })}><option>Groceries</option><option>Dining</option><option>Transport</option><option>Shopping</option><option>Housing</option><option>Income</option><option>Other</option></select></label><label>Description<input value={entry.description} onChange={(event) => setEntry({ ...entry, description: event.target.value })} placeholder="What was it for?" /></label><button className="primary-button submit-button" type="submit"><Plus size={16} /> Save transaction</button></>}</form></div>}
    </div>
  );
}

function AuthPage({ form, setForm, mode, setMode, onSubmit, error, notice }) {
  return <div className="auth-page"><div className="auth-card"><a className="brand" href="#"><span className="brand-mark"><Wallet size={19} /></span> fintrack<span className="brand-period">.</span></a><div className="auth-illustration"><div className="auth-orbit orbit-one" /><div className="auth-orbit orbit-two" /><div className="auth-illustration-card"><div className="auth-card-label">TOTAL BALANCE</div><b>$12,840<span>.50</span></b><div className="auth-card-chart"><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /></div></div><span className="float-icon float-wallet"><Wallet size={18} /></span><span className="float-icon float-arrow"><ArrowUpRight size={18} /></span></div><h1>{mode === 'login' ? 'Welcome back' : 'Create your account'}</h1><p className="auth-subtitle">{mode === 'login' ? 'Your money, all in one place.' : 'A clearer picture of your finances starts here.'}</p>{notice && <div className="notice-banner">{notice}</div>}{error && <div className="error-banner">{error}</div>}<form onSubmit={onSubmit} className="auth-form">{mode === 'register' && <label>Your name<input required value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} placeholder="Sam Rivera" /></label>}<label>Email address<input required type="email" value={form.email} onChange={(event) => setForm({ ...form, email: event.target.value })} placeholder="you@example.com" /></label><label>Password<input required type="password" minLength={8} value={form.password} onChange={(event) => setForm({ ...form, password: event.target.value })} placeholder="At least 8 characters" /></label><button className="primary-button auth-submit">{mode === 'login' ? 'Sign in' : 'Create account'} <ArrowUpRight size={16} /></button></form><p className="auth-switch">{mode === 'login' ? 'New to FinTrack?' : 'Already have an account?'} <button onClick={() => setMode(mode === 'login' ? 'register' : 'login')}>{mode === 'login' ? 'Create an account' : 'Sign in'}</button></p><div className="auth-security"><ShieldCheck size={14} /> Your financial data is always private and secure.</div></div><div className="auth-side-copy">SPEND WITH INTENTION. SAVE WITH CONFIDENCE.</div></div>;
}

export default App;
