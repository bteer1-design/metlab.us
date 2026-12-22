(() => {
  'use strict';
  const el = id => document.getElementById(id);
  const authCard = el('access-card');
  const toggle = el('staff-login-toggle');
  const accountBar = el('account-bar');
  const editor = el('editor');
  const loginForm = el('login-form');
  const publishForm = el('publish-form');
  const loginButton = el('login-button');
  const publishButton = el('publish-button');
  const signoutButton = el('signout-button');
  const cancelEdit = el('cancel-edit');
  const filterContainer = el('region-filters');
  const discussionList = el('discussion-list');
  const emptyState = el('empty-state');
  const deskError = el('desk-error');
  const countLabel = el('discussion-count');
  const retryButton = el('retry-button');
  const config = window.METLABS_SUPABASE || {};
  const fields = {title:'title', region:'region', valid_period:'valid', confidence:'confidence', synopsis:'synopsis', body:'body'};
  const columns = 'id, title, region, valid_period, confidence, synopsis, body, created_at, updated_at, author_display_name, author_position, author_specialties';
  let client;
  let activeUser = null;
  let staffProfile = null;
  let canPublish = false;
  let version = 0;
  let listVersion = 0;
  let posts = [];
  let listLoaded = false;
  let selectedRegion = null;
  let pendingSessionUser = null;
  let editingId = null;

  function status(id, message, kind = '') {
    const target = el(id);
    target.textContent = message;
    target.dataset.kind = kind;
  }

  function showLogin(open) {
    authCard.hidden = !open;
    toggle.setAttribute('aria-expanded', String(open));
    toggle.textContent = open ? 'Hide sign in' : 'Staff sign in';
  }

  toggle.addEventListener('click', () => {
    showLogin(authCard.hidden);
    if (!authCard.hidden) el('login-email').focus();
  });

  function getPublicKey() {
    const key = String(config.publishableKey || '').trim();
    if (key.startsWith('sb_publishable_') && key.length > 'sb_publishable_'.length) return key;
    // Accept legacy anon keys, but never secret or service-role keys.
    try {
      const payload = key.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
      if (key.split('.').length === 3 && JSON.parse(atob(payload)).role === 'anon') return key;
    } catch (_) {}
    return null;
  }

  function getProjectUrl() {
    try {
      const url = new URL(String(config.url || '').trim());
      if (url.protocol !== 'https:' || url.username || url.password ||
          url.pathname !== '/' || url.search || url.hash ||
          /YOUR_PROJECT_REF/i.test(url.hostname)) return null;
      return url.origin;
    } catch (_) { return null; }
  }

  function resetEditor(message = '', kind = '') {
    editingId = null;
    publishForm.reset();
    el('editor-title').textContent = 'Publish a discussion';
    publishButton.textContent = 'Publish discussion';
    publishButton.disabled = false;
    cancelEdit.hidden = true;
    cancelEdit.disabled = false;
    status('publish-status', message, kind);
    showEditorByline();
  }

  function clearStaff(message = '', kind = '', keepLoginOpen = false) {
    activeUser = null;
    staffProfile = null;
    canPublish = false;
    accountBar.hidden = true;
    editor.hidden = true;
    toggle.hidden = false;
    showLogin(keepLoginOpen);
    el('account-email').textContent = '';
    el('account-role').textContent = 'Forecast reader';
    el('account-tags').replaceChildren();
    el('account-tags').hidden = true;
    resetEditor();
    status('account-status', '');
    status('login-status', message, kind);
    // The public list stays visible; only staff controls disappear.
    if (listLoaded) render();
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

  // Only public profile fields returned by the database are displayed.
  function profileFromPost(item) {
    return {
      display_name: item.author_display_name,
      forecast_position: item.author_position,
      specialties: item.author_specialties
    };
  }

  function renderByline(parent, profile, showName = true) {
    parent.replaceChildren();
    const name = String(profile?.display_name || '').trim();
    const position = String(profile?.forecast_position || '').trim();
    const specialties = Array.isArray(profile?.specialties)
      ? [...new Set(profile.specialties.filter(v => typeof v === 'string').map(v => v.trim()).filter(Boolean))]
      : [];
    if (showName) appendText(parent, 'span', 'byline-name', name || 'MET LABS Forecast Desk');
    if (position) appendText(parent, 'span', 'forecaster-tag position', position);
    for (const specialty of specialties) {
      appendText(parent, 'span', 'forecaster-tag specialty', specialty);
    }
    return Boolean(name && position);
  }

  function showEditorByline(item = null) {
    el('editor-byline-label').textContent = item ? 'Original forecaster' : 'Publishing as';
    const complete = renderByline(el('editor-byline'), item ? profileFromPost(item) : staffProfile);
    el('editor-byline-hint').textContent = item
      ? 'Editing a discussion does not change its original forecaster attribution.'
      : complete
        ? 'Your name, position and specialties will be attached automatically.'
        : 'No complete forecaster profile is assigned yet. Ask a MetLabs administrator to set your name and position.';
  }

  function hasDraft() {
    return Object.values(fields).some(name => el('post-' + name).value.trim());
  }

  function beginEdit(item) {
    if (!activeUser || !canPublish || publishButton.disabled) return;
    if (hasDraft() && !window.confirm('Replace the current unsaved draft with this discussion?')) return;
    resetEditor();
    editingId = item.id;
    showEditorByline(item);
    for (const [column, name] of Object.entries(fields)) {
      el('post-' + name).value = item[column] || '';
    }
    el('editor-title').textContent = 'Edit discussion';
    publishButton.textContent = 'Save changes';
    cancelEdit.hidden = false;
    editor.scrollIntoView({behavior:'smooth', block:'start'});
    el('post-title').focus({preventScroll:true});
  }

  cancelEdit.addEventListener('click', () => {
    if (!publishButton.disabled && (!hasDraft() || window.confirm('Discard your unsaved changes?'))) resetEditor();
  });

  function render() {
    if (!listLoaded) return;
    const regions = [...new Set(posts.map(p => p.region))].sort();
    if (selectedRegion !== null && !regions.includes(selectedRegion)) selectedRegion = null;
    filterContainer.replaceChildren(filterContainer.firstElementChild);
    for (const region of [null, ...regions]) {
      const button = appendText(filterContainer, 'button', 'region-filter', region === null ? 'All regions' : region);
      button.type = 'button';
      button.setAttribute('aria-pressed', String(region === selectedRegion));
      button.addEventListener('click', () => { selectedRegion = region; render(); });
    }
    const visible = selectedRegion === null ? posts : posts.filter(p => p.region === selectedRegion);
    countLabel.textContent = visible.length + (visible.length === 1 ? ' discussion' : ' discussions');
    if (selectedRegion !== null) countLabel.textContent += ' · ' + selectedRegion;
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
      const byline = appendText(article, 'div', 'forecaster-byline', '');
      appendText(byline, 'span', 'byline-label', 'Forecaster:');
      const author = appendText(byline, 'div', 'forecaster-byline', '');
      author.style.margin = '0';
      renderByline(author, profileFromPost(item));
      const meta = appendText(article, 'p', 'meta', '');
      appendText(meta, 'span', '', 'Issued ' + issueDate(item.created_at));
      appendText(meta, 'span', '', 'Valid ' + item.valid_period);
      if (item.updated_at) appendText(meta, 'span', '', 'Updated ' + issueDate(item.updated_at));
      const body = appendText(article, 'div', 'discussion-body', '');
      const synopsis = appendText(body, 'p', '', '');
      appendText(synopsis, 'strong', '', 'Synopsis: ');
      synopsis.append(document.createTextNode(item.synopsis));
      // Never interpret authored content as HTML.
      appendText(body, 'div', 'discussion-text', item.body);
      if (activeUser && canPublish) {
        const actions = appendText(article, 'div', 'discussion-actions', '');
        const editButton = appendText(actions, 'button', 'action secondary', 'Edit discussion');
        editButton.type = 'button';
        editButton.addEventListener('click', () => beginEdit(item));
      }
    }
  }

  function unavailable(message) {
    listLoaded = false;
    posts = [];
    discussionList.replaceChildren();
    discussionList.hidden = true;
    filterContainer.hidden = true;
    emptyState.hidden = true;
    countLabel.textContent = 'Discussions unavailable';
    status('desk-status', message, 'error');
    deskError.hidden = false;
  }

  async function loadDiscussions() {
    if (!client) return false;
    const request = ++listVersion;
    countLabel.textContent = 'Loading discussions…';
    retryButton.disabled = true;
    deskError.hidden = true;
    try {
      // Public SELECT works using the same publishable key, without a session.
      const {data, error} = await client.from('metlabs_forecast_discussions')
        .select(columns).order('created_at', {ascending: false});
      if (error) throw error;
      if (request !== listVersion) return false;
      posts = data || [];
      listLoaded = true;
      render();
      return true;
    } catch (error) {
      if (request !== listVersion) return false;
      unavailable('Could not load discussions. Please try again shortly.');
      console.warn('Forecast discussion load failed:', error.code || error.message);
      return false;
    } finally {
      if (request === listVersion) retryButton.disabled = false;
    }
  }

  async function checkEditor(userId, snapshot) {
    try {
      const {data, error} = await client.from('metlabs_forecast_editors')
        .select('user_id, display_name, forecast_position, specialties').eq('user_id', userId).maybeSingle();
      if (error) throw error;
      if (snapshot !== version || activeUser?.id !== userId) return;
      canPublish = Boolean(data);
      staffProfile = data || null;
      const accountTags = el('account-tags');
      renderByline(accountTags, staffProfile, false);
      accountTags.hidden = !canPublish || !accountTags.children.length;
      if (canPublish && staffProfile.display_name) el('account-email').textContent = staffProfile.display_name;
      showEditorByline();
      editor.hidden = !canPublish;
      el('account-role').textContent = canPublish ? 'Authorized forecast editor' : 'Forecast reader';
      if (listLoaded) render();
    } catch (error) {
      if (snapshot !== version || activeUser?.id !== userId) return;
      status('account-status', 'Editor permissions could not be checked. Publishing is unavailable; reload to try again.', 'error');
      console.warn('Forecast editor check failed:', error.code || error.message);
    }
  }

  async function openSession(session, snapshot) {
    if (!session || snapshot !== version) return;
    try {
      const {data, error} = await client.auth.getUser();
      if (snapshot !== version) return;
      if (error || !data?.user || data.user.id !== session.user.id || data.user.is_anonymous) throw error || new Error('Invalid session');
      activeUser = data.user;
      el('account-email').textContent = activeUser.email || 'MetLabs account';
      showLogin(false);
      toggle.hidden = true;
      accountBar.hidden = false;
      loginForm.reset();
      loginButton.disabled = false;
      status('login-status', '');
      await Promise.all([checkEditor(activeUser.id, snapshot), loadDiscussions()]);
    } catch (_) {
      if (snapshot !== version) return;
      pendingSessionUser = null;
      clearStaff('Your session could not be verified. Please sign in again.', 'error', true);
      loginButton.disabled = false;
      loadDiscussions();
    }
  }

  function configError(message) {
    status('login-status', message, 'error');
    unavailable('The Forecast service is temporarily unavailable.');
    retryButton.hidden = true;
  }

  const projectUrl = getProjectUrl();
  const publicKey = getPublicKey();
  if (!window.METLABS_SUPABASE) {
    configError('The site could not load supabase-config.js. Check that the file is deployed in the same folder as forecast.html.');
    return;
  }
  if (!projectUrl) {
    configError('The Supabase Project URL is missing or invalid. Use the HTTPS project URL, without a path.');
    return;
  }
  if (!publicKey) {
    configError('The public API key is missing or invalid. Use the project publishable key or legacy anon key.');
    return;
  }
  if (!window.supabase?.createClient) {
    configError('The Supabase sign-in library could not load. Check your connection and reload.');
    return;
  }
  try {
    client = window.supabase.createClient(projectUrl, publicKey);
  } catch (_) {
    configError('Unable to initialize Forecast access. Check the project configuration.');
    return;
  }

  client.auth.onAuthStateChange((event, session) => {
    const userId = session?.user?.id || null;
    if (userId && (activeUser?.id === userId || pendingSessionUser === userId)) return;
    const snapshot = ++version;
    pendingSessionUser = userId;
    if (!userId) {
      clearStaff();
      loginButton.disabled = false;
      setTimeout(() => loadDiscussions(), 0);
      return;
    }
    clearStaff('Verifying your session…', '', true);
    loginButton.disabled = true;
    // Avoid making Supabase API calls inside the synchronous auth event.
    setTimeout(() => openSession(session, snapshot), 0);
  });

  // Load the public desk independently of staff authentication.
  loadDiscussions();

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
    } catch (error) {
      const messages = {
        invalid_credentials: 'Unable to sign in. Check your email and password.',
        email_not_confirmed: 'Confirm your email before signing in.',
        over_request_rate_limit: 'Too many sign-in attempts. Please wait and try again.'
      };
      status('login-status', messages[error.code] || 'Unable to sign in. Check your credentials and the Supabase project connection.', 'error');
      loginButton.disabled = false;
      console.warn('Forecast sign-in failed:', error.code || error.message);
    } finally {
      el('login-password').value = '';
    }
  });

  signoutButton.addEventListener('click', async () => {
    signoutButton.disabled = true;
    status('account-status', 'Signing out…');
    try {
      const {error} = await client.auth.signOut({scope:'local'});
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
    const id = editingId;
    const record = Object.fromEntries(Object.entries(fields).map(([column, name]) => [column, el('post-' + name).value.trim()]));
    if (Object.values(record).some(v => !v)) {
      status('publish-status', 'Complete every field before saving.', 'error');
      return;
    }
    publishButton.disabled = true;
    cancelEdit.disabled = true;
    status('publish-status', id ? 'Saving changes…' : 'Publishing…');
    try {
      if (id) {
        const {data, error} = await client.from('metlabs_forecast_discussions')
          .update(record).eq('id', id).select('id').maybeSingle();
        if (error || !data?.id) throw error || new Error('Update was not applied');
      } else {
        const {error} = await client.from('metlabs_forecast_discussions').insert(record);
        if (error) throw error;
      }
      if (snapshot !== version || !activeUser) return;
      selectedRegion = null;
      const refreshed = await loadDiscussions();
      if (snapshot === version) {
        const result = id ? 'Discussion updated.' : 'Discussion published.';
        resetEditor(refreshed ? result : result + ' Reload the list to see it.', 'success');
      }
    } catch (error) {
      if (snapshot !== version) return;
      status('publish-status', 'Could not save. Your draft remains in the form. Check editor access and your connection.', 'error');
      console.warn('Forecast save failed:', error.code || error.message);
    } finally {
      if (snapshot === version) {
        publishButton.disabled = false;
        cancelEdit.disabled = false;
      }
    }
  });
})();
