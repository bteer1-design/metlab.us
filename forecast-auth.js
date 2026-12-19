(() => {
  'use strict';
  const el = id => document.getElementById(id);
  const authCard = el('access-card');
  const content = el('forecast-content');
  const editor = el('editor');
  const loginForm = el('login-form');
  const publishForm = el('publish-form');
  const loginButton = el('login-button');
  const publishButton = el('publish-button');
  const signoutButton = el('signout-button');
  const filterContainer = el('region-filters');
  const discussionList = el('discussion-list');
  const emptyState = el('empty-state');
  const deskError = el('desk-error');
  const countLabel = el('discussion-count');
  const retryButton = el('retry-button');
  const config = window.METLABS_SUPABASE || {};
  let client;
  let activeUser = null;
  let canPublish = false;
  let version = 0;
  let listVersion = 0;
  let posts = [];
  let selectedRegion = 'All regions';
  let pendingSessionUser = null;

  function status(id, message, kind = '') {
    const target = el(id);
    target.textContent = message;
    target.dataset.kind = kind;
  }

  function getPublicKey() {
    const key = String(config.publishableKey || '').trim();
    if (key.startsWith('sb_publishable_')) return key;
    // Accept legacy anon keys, never service-role JWTs or sb_secret keys.
    try {
      const payload = key.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
      if (key.split('.').length === 3 && JSON.parse(atob(payload)).role === 'anon') return key;
    } catch (_) {}
    return null;
  }

  function lock(message = '', kind = '') {
    activeUser = null;
    canPublish = false;
    posts = [];
    selectedRegion = 'All regions';
    listVersion++;
    content.hidden = true;
    editor.hidden = true;
    authCard.hidden = false;
    discussionList.replaceChildren();
    discussionList.hidden = true;
    filterContainer.replaceChildren(filterContainer.firstElementChild);
    filterContainer.hidden = true;
    emptyState.hidden = true;
    deskError.hidden = true;
    el('account-email').textContent = '';
    publishForm.reset();
    publishButton.disabled = false;
    status('publish-status', '');
    status('account-status', '');
    status('login-status', message, kind);
  }

  function issueDate(value) {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? 'Time not specified' :
      date.toLocaleString('en-US', {dateStyle:'medium', timeStyle:'short', timeZone:'UTC'}) + ' UTC';
  }

  function appendText(parent, tag, className, value) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    node.textContent = value;
    parent.append(node);
    return node;
  }

  function render() {
    if (!activeUser) return;
    const regions = [...new Set(posts.map(p => p.region))].sort();
    if (!regions.includes(selectedRegion)) {
      selectedRegion = 'All regions';
    }
    filterContainer.replaceChildren(filterContainer.firstElementChild);
    for (const region of ['All regions', ...regions]) {
      const button = appendText(filterContainer, 'button', 'region-filter', region);
      button.type = 'button';
      button.setAttribute('aria-pressed', String(region === selectedRegion));
      button.addEventListener('click', () => {
        selectedRegion = region;
        render();
      });
    }
    const visible = selectedRegion === 'All regions' ? posts : posts.filter(p => p.region === selectedRegion);
    countLabel.textContent = visible.length + (visible.length === 1 ? ' discussion' : ' discussions');
    if (selectedRegion !== 'All regions') countLabel.textContent += ' · ' + selectedRegion;
    filterContainer.hidden = posts.length === 0;
    discussionList.replaceChildren();
    discussionList.hidden = visible.length === 0;
    emptyState.hidden = visible.length > 0;
    deskError.hidden = true;
    for (const item of visible) {
      const article = appendText(discussionList, 'article', 'discussion', '');
      const top = appendText(article, 'div', 'discussion-top', '');
      const heading = appendText(top, 'div', '', '');
      appendText(heading, 'p', 'region-name', item.region);
      appendText(heading, 'h3', '', item.title);
      appendText(top, 'span', 'confidence', item.confidence === 'Not specified' ? 'Confidence not specified' : item.confidence + ' confidence');
      const meta = appendText(article, 'p', 'meta', '');
      appendText(meta, 'span', '', 'Issued ' + issueDate(item.created_at));
      appendText(meta, 'span', '', 'Valid ' + item.valid_period);
      const body = appendText(article, 'div', 'discussion-body', '');
      const synopsis = appendText(body, 'p', '', '');
      appendText(synopsis, 'strong', '', 'Synopsis: ');
      synopsis.append(document.createTextNode(item.synopsis));
      // Authored content is plain text, not executable HTML.
      appendText(body, 'div', 'discussion-text', item.body);
    }
  }

  async function loadDiscussions() {
    if (!activeUser) return false;
    const snapshot = version;
    const request = ++listVersion;
    countLabel.textContent = 'Loading discussions…';
    retryButton.disabled = true;
    deskError.hidden = true;
    try {
      const {data, error} = await client.from('metlabs_forecast_discussions')
        .select('id, title, region, valid_period, confidence, synopsis, body, created_at')
        .order('created_at', {ascending: false});
      if (error) throw error;
      if (snapshot !== version || request !== listVersion || !activeUser) return false;
      posts = data || [];
      render();
      return true;
    } catch (error) {
      if (snapshot !== version || request !== listVersion || !activeUser) return false;
      posts = [];
      discussionList.replaceChildren();
      discussionList.hidden = true;
      filterContainer.hidden = true;
      emptyState.hidden = true;
      countLabel.textContent = 'Discussions unavailable';
      status('desk-status', 'Could not load discussions. Check the connection or ask an administrator to verify database setup.', 'error');
      deskError.hidden = false;
      console.warn('Forecast discussion load failed:', error.code || error.message);
      return false;
    } finally {
      if (request === listVersion) retryButton.disabled = false;
    }
  }

  async function checkEditor(userId, snapshot) {
    canPublish = false;
    editor.hidden = true;
    el('account-role').textContent = 'Forecast reader';
    try {
      const {data, error} = await client.from('metlabs_forecast_editors')
        .select('user_id').eq('user_id', userId).maybeSingle();
      if (error) throw error;
      if (snapshot !== version || activeUser?.id !== userId) return;
      canPublish = Boolean(data);
      editor.hidden = !canPublish;
      el('account-role').textContent = canPublish ? 'Authorized forecast editor' : 'Forecast reader';
    } catch (error) {
      if (snapshot !== version || activeUser?.id !== userId) return;
      status('account-status', 'Editor permissions could not be checked. Publishing is unavailable; reload to try again.', 'error');
      console.warn('Forecast editor check failed:', error.code || error.message);
    }
  }

  async function openSession(session, snapshot) {
    if (!session || snapshot !== version) return;
    try {
      // Verify the user with Supabase before displaying the protected view.
      const {data, error} = await client.auth.getUser();
      if (snapshot !== version) return;
      if (error || !data?.user || data.user.id !== session.user.id || data.user.is_anonymous) throw error || new Error('Invalid session');
      activeUser = data.user;
      el('account-email').textContent = activeUser.email || 'MetLabs account';
      authCard.hidden = true;
      content.hidden = false;
      loginForm.reset();
      loginButton.disabled = false;
      status('login-status', '');
      await Promise.all([checkEditor(activeUser.id, snapshot), loadDiscussions()]);
    } catch (error) {
      if (snapshot !== version) return;
      pendingSessionUser = null;
      lock('Your session could not be verified. Please sign in again.', 'error');
      loginButton.disabled = false;
    }
  }

  const publicKey = getPublicKey();
  if (!publicKey || !/^https:\/\/[^/]+\/?$/.test(config.url || '') || /YOUR_PROJECT_REF/i.test(config.url || '')) {
    status('login-status', 'Forecast access is not configured yet. The site administrator must add the Supabase project URL and public key.', 'error');
    return;
  }
  if (!window.supabase?.createClient) {
    status('login-status', 'The sign-in service could not load. Check your connection and reload.', 'error');
    return;
  }
  try {
    client = window.supabase.createClient(config.url, publicKey);
  } catch (_) {
    status('login-status', 'Unable to initialize Forecast access. Check the project configuration.', 'error');
    return;
  }

  client.auth.onAuthStateChange((event, session) => {
    const userId = session?.user?.id || null;
    if (userId && (activeUser?.id === userId || pendingSessionUser === userId)) return;
    const snapshot = ++version;
    pendingSessionUser = userId;
    if (!userId) {
      lock();
      loginButton.disabled = false;
      return;
    }
    lock('Verifying your session…');
    loginButton.disabled = true;
    // Do not call Supabase APIs inside the synchronous auth event callback.
    setTimeout(() => openSession(session, snapshot), 0);
  });

  loginForm.addEventListener('submit', async event => {
    event.preventDefault();
    if (loginButton.disabled) return;
    loginButton.disabled = true;
    status('login-status', 'Signing in…');
    try {
      const {error} = await client.auth.signInWithPassword({
        email: el('login-email').value.trim(),
        password: el('login-password').value
      });
      if (error) throw error;
      // The auth listener unlocks the forecast desk only after user verification.
    } catch (_) {
      status('login-status', 'Unable to sign in. Check your email and password, or try again shortly.', 'error');
      loginButton.disabled = false;
    } finally {
      el('login-password').value = '';
    }
  });

  signoutButton.addEventListener('click', async () => {
    signoutButton.disabled = true;
    status('account-status', 'Signing out…');
    try {
      const {error} = await client.auth.signOut({scope: 'local'});
      if (error) throw error;
    } catch (_) {
      status('account-status', 'Sign-out failed. Please try again.', 'error');
    } finally {
      signoutButton.disabled = false;
    }
  });

  retryButton.addEventListener('click', loadDiscussions);

  publishForm.addEventListener('submit', async event => {
    event.preventDefault();
    if (!activeUser || !canPublish || publishButton.disabled) return;
    const snapshot = version;
    const record = {
      title: el('post-title').value.trim(),
      region: el('post-region').value.trim(),
      valid_period: el('post-valid').value.trim(),
      confidence: el('post-confidence').value,
      synopsis: el('post-synopsis').value.trim(),
      body: el('post-body').value.trim()
    };
    if (Object.values(record).some(v => !v)) {
      status('publish-status', 'Complete every field before publishing.', 'error');
      return;
    }
    publishButton.disabled = true;
    status('publish-status', 'Publishing…');
    try {
      // The database enforces editor membership even if someone bypasses this form.
      const {error} = await client.from('metlabs_forecast_discussions').insert(record);
      if (error) throw error;
      if (snapshot !== version || !activeUser) return;
      publishForm.reset();
      selectedRegion = 'All regions';
      const refreshed = await loadDiscussions();
      if (snapshot === version) status('publish-status', refreshed ? 'Discussion published.' : 'Discussion published. Reload the list to see it.', 'success');
    } catch (error) {
      if (snapshot !== version) return;
      status('publish-status', 'Could not publish. Your draft is still in the form. Check your editor access and connection.', 'error');
      console.warn('Forecast publishing failed:', error.code || error.message);
    } finally {
      if (snapshot === version) publishButton.disabled = false;
    }
  });
})();
