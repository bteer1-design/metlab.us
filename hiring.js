"use strict";
const $ = (s) => document.querySelector(s),
  root = $("#app"),
  modal = $("#modal");
let resources = [],
  intent = null;
let mode = document.body.dataset.mode,
  page = "Overview",
  role = "",
  dep = "",
  db,
  user,
  jobs = [],
  apps = [],
  logs = [],
  filter = "",
  jobFilter = "",
  statusFilter = "",
  busy = false;
const stages = [
    "New",
    "Screening",
    "Interview",
    "Final review",
    "Offer",
    "Accepted",
    "Hired",
    "Rejected",
    "Withdrawn",
    "Declined",
  ],
  departments = [
    "Atmospheric Sciences",
    "Engineering",
    "Chemical Sciences",
    "Technology",
    "Research",
    "Emergency Management",
    "Human Resources",
    "Education",
  ],
  types = ["Full-time", "Part-time", "Internship", "Co-op", "Fellowship"],
  places = ["Onsite", "Hybrid", "Remote"],
  tasks = [
    "Orientation",
    "Equipment",
    "Access",
    "Training",
    "Benefits briefing",
    "Policy review",
    "30 days",
    "60 days",
    "90 days",
  ],
  rubric = [
    "Technical knowledge",
    "Problem solving",
    "Communication",
    "Relevant projects",
    "Teamwork",
    "Adaptability",
    "Motivation",
  ],
  max = [25, 20, 15, 15, 10, 10, 5],
  navs = {
    Overview: "grid-alt",
    Positions: "news",
    Applicants: "group",
    Interviews: "calendar-week",
    Offers: "clipboard",
    Onboarding: "task",
    Employees: "group",
    "Time off": "calendar-week",
    "Payroll Center": "wallet",
    "Policies & benefits": "news",
    Reports: "line-chart",
    Activity: "clipboard",
  };
const esc = (x) =>
    String(x ?? "").replace(
      /[&<>"']/g,
      (c) =>
        ({
          "&": "&amp;",
          "<": "&lt;",
          ">": "&gt;",
          '"': "&quot;",
          "'": "&#39;",
        })[c],
    ),
  icon = (x) =>
    `<svg aria-hidden="true" viewBox="0 0 24 24"><use href="#bx-${x}"/></svg>`,
  btn = (label, action, id = "", cls = "") =>
    `<button type="button" class="${cls}" data-action="${esc(action)}" data-id="${esc(id)}">${label}</button>`,
  tag = (x, n = 0) => `<span class="tag t${n % 4}">${esc(x)}</span>`,
  empty = (t) => `<p class="empty">${esc(t)}</p>`,
  job = (id) => jobs.find((j) => j.id === id),
  app = (id) => apps.find((a) => a.id === id),
  when = (t) =>
    new Date(t).toLocaleString(undefined, {
      dateStyle: "medium",
      timeStyle: "short",
    }),
  initials = (a) =>
    `<span class="avatar">${esc(
      a.profile.name
        .split(" ")
        .map((x) => x[0])
        .join("")
        .slice(0, 2)
        .toUpperCase(),
    )}</span>`,
  hasHiringRole = () => ["Administrator", "HR Manager"].includes(role),
  staff = () => mode === "hr" && hasHiringRole(),
  team = () => apps.filter((a) => a.owner_id !== user?.id),
  byStage = (s) => team().filter((a) => a.stage === s),
  history = (a) => logs.filter((l) => l.app === a.id),
  short = (id) => id.slice(0, 8).toUpperCase(),
  options = (list, val = "") =>
    list
      .map((x) => `<option ${x === val ? "selected" : ""}>${esc(x)}</option>`)
      .join(""),
  field = (key, label, type = "text", req = true, val = "") =>
    `<label class="${type === "area" ? "wide" : ""}">${esc(label)}${Array.isArray(type) ? `<select name="${key}" ${req ? "required" : ""}>${options(type, val)}</select>` : type === "area" ? `<textarea maxlength="5500" name="${key}" ${req ? "required" : ""}>${esc(val)}</textarea>` : `<input name="${key}" type="${type}" ${req ? "required" : ""} ${type === "file" ? 'accept="application/pdf"' : ""} maxlength="300" value="${esc(val)}">`}</label>`,
  form = (cmd, id, html, label = cmd) =>
    `<form class="form" data-cmd="${cmd}" data-id="${esc(id)}">${html}<div class="wide"><button class="primary">${esc(label)}</button></div></form>`,
  link = (m, label) => `<a class="btn" href="${m}.html">${label}</a>`,
  brand = `<div class="brand"><img alt="" src="Met%20Labs%20Storm%20Cloud%20Logo.webp"><div>MET LABS<small>People &amp; careers</small></div></div>`,
  events = (l) =>
    `<div class="line"><div class="split"><b>${esc(l.action)}</b><small>${when(l.created)}</small></div>${Object.entries(
      l.details || {},
    )
      .map(
        ([k, v]) =>
          `<div class="pre"><small>${esc(/^s[1-7]$/.test(k) ? rubric[+k[1] - 1] : k)} · </small>${esc(k === "time" ? when(v) : v)}</div>`,
      )
      .join("")}</div>`;
function pop(title, content) {
  modal.innerHTML = `<div class="split"><h2>${esc(title)}</h2>${btn(icon("x") + " Close", "close")}</div>${content}<p class="error" role="alert"></p>`;
  if (!modal.open) modal.showModal();
  modal.scrollTop = 0;
}
function fail(e) {
  let msg = e.message || String(e);
  if (e.code === "23505" && msg.includes("hr_folder_names"))
    msg = "That folder name is already in use.";
  else if (msg.includes("duplicate key"))
    msg = "An application or evaluation already exists.";
  if (modal.open) {
    modal.querySelector(".error").textContent = msg;
    modal.scrollTop = modal.scrollHeight;
  } else toast(msg);
}
let timer;
function toast(t) {
  clearTimeout(timer);
  $("#notice").textContent = t;
  timer = setTimeout(() => ($("#notice").textContent = ""), 5500);
}
async function get(q) {
  let { data, error } = await q;
  if (error) throw error;
  return data;
}
async function read(table, cols = "*") {
  let out = [];
  for (let i = 0; ; i += 500) {
    let query = db.from("hr_" + table).select(cols);
    if (mode === "careers" && table === "jobs")
      query = query.eq("state", "Open");
    if (mode === "candidate" && table === "apps")
      query = query.eq("owner_id", user.id);
    if (mode === "candidate" && table === "history")
      query = query.eq("shared", true);
    const rows = await get(
      query
        .order("created", { ascending: false })
        .order("id")
        .range(i, i + 499),
    );
    out.push(...rows);
    if (rows.length < 500) return out;
  }
}
async function load() {
  {
    if (!db) {
      let c = window.METLABS_SUPABASE;
      if (!window.supabase || !c)
        throw Error(
          "Unable to load Supabase. Check your connection and site configuration.",
        );
      db = supabase.createClient(c.url, c.publishableKey);
      db.auth.onAuthStateChange((event, session) => {
        if (user && user.id !== session?.user.id) {
          modal.close();
          viewer.close();
          root.replaceChildren();
          location.reload();
        }
      });
    }
    user = (await get(db.auth.getSession())).session?.user;
    role = null;
    dep = null;
    if (mode === "hr") {
      modal.close();
      root.textContent = "Checking hiring access…";
      jobs = [];
      apps = [];
      logs = [];
      resources = [];
      ++payGeneration; payRuns=[]; payEntries=[]; payAudit=[];
      if (user) role = await get(db.rpc("hr_role"));
      if (!staff()) {
        render();
        return;
      }
    }
    jobs = await read("jobs", "id,title,department,details,state,created");

    apps = [];
    logs = [];
    if (user && (mode === "candidate" || staff())) {
      resources = await read("resources");
      try {
        folders = (await read("folders")).sort((a, b) =>
          a.name.localeCompare(b.name),
        );
        storageReady = true;
      } catch {
        folders = [];
        storageReady = false;
      }
      apps = await read("apps");
      logs = await read("history");
      if (mode === "candidate") {
        apps = apps.filter((a) => a.owner_id === user.id);
        logs = logs.filter((l) => l.shared && apps.some((a) => a.id === l.app));
      }
    }
  }
  render();
}
function login(signup = false) {
  pop(
    signup ? "Create candidate account" : "Sign in",
    form(
      signup ? "Signup" : "Login",
      "",
      field("email", "Email", "email") +
        field(
          "password",
          "Password (at least 8 characters)",
          "password",
        ).replace('type="password"', 'type="password" minlength="8"'),
      signup ? "Create account" : "Sign in",
    ) +
      (mode === "hr"
        ? ""
        : btn(
            signup ? "Already registered? Sign in" : "Create account",
            signup ? "login" : "signup",
          )),
  );
}
function render() {
  const banner = "";
  let head = `<header>${staff() ? `<div class="row">${tag(role, 1)} ${esc(dep || "Human Resources")}</div>` : brand}<div class="row">${mode !== "careers" ? link("careers", "Careers") : ""}${mode !== "candidate" ? link("candidate", "My applications") : ""}${`<a href="${mode === "hr" ? "employee" : "index"}.html" class="btn">${mode === "hr" ? "Employee portal" : "Home"}</a>${user ? btn("Sign out", "logout") : btn("Sign in", "login")}`}${btn(icon("refresh") + " Refresh", "refresh")}</div></header>`;
  if (staff()) {
    root.innerHTML =
      banner +
      `<div class="layout"><aside>${brand}<nav>${Object.entries(navs)
        .map(
          ([n, i], k) =>
            ([0, 1, 5].includes(k)
              ? `<small>${k === 0 ? "Workspace" : k === 1 ? "Recruiting" : "People"}</small>`
              : "") + btn(icon(i) + n, "page", n, page === n ? "active" : ""),
        )
        .join(
          "",
        )}</nav></aside><main>${head}<div class="split"><div><div class="eyebrow">${page === "Payroll Center" ? "HR &amp; compensation" : "Talent operations"}</div><h1>${page === "Overview" ? "Hiring overview" : page}</h1></div><div class="row">${role === "Administrator" ? btn("Manage HR access", "Access") : ""}${page === "Payroll Center" ? "" : btn(icon("plus") + " Request position", "Request", "", "primary")}</div></div><div id="view"></div></main></div>`;
    view();
  } else {
    root.innerHTML =
      banner + `<main class="public">${head}<div id="view"></div></main>`;
    if (mode === "careers") careers();
    else if (!user)
      $("#view").innerHTML =
        `<section><h2>${mode === "hr" ? "HR access" : "Your applications"}</h2><p>Sign in to continue.</p>${btn("Sign in", "login", "", "primary")} ${mode === "candidate" ? btn("Create account", "signup") : ""}</section>`;
    else if (mode === "hr")
      $("#view").innerHTML = empty(
        "Hiring is restricted to HR Managers and Met Labs administrators. Contact an administrator if you need access.",
      );
    else
      $("#view").innerHTML =
        `<div class="eyebrow">${esc(user.email)}</div><h1>My applications</h1>${
          apps
            .filter((a) => a.owner_id === user.id)
            .map(
              (a) =>
                `<section>${tag(a.stage, 1)}<h2>${esc(job(a.job)?.title)}</h2><p>ML-${short(a.id)} · ${when(a.created)}</p>${btn(a.stage === "Offer" ? "Review offer" : a.stage === "Hired" ? "My onboarding" : "View updates", "detail", a.id, "primary")}</section>`,
            )
            .join("") ||
          empty("No applications yet. Explore Careers to get started.")
        }`;
  }
}
function careers() {
  $("#view").innerHTML =
    `<div class="hero"><div class="eyebrow">Met Labs careers</div><h1>Start your career<br>in applied science.</h1><p>Explore opportunities in forecasting, engineering and research. Show us what you’ve built in class, in the lab or in the field.</p></div><h2>Open positions</h2><div class="row filters"><input aria-label="Search roles" placeholder="Search by title, skill or city" id="search"><select aria-label="Department" id="department">${options(["All departments", ...departments])}</select><select aria-label="Workplace" id="workplace">${options(["Any workplace", ...places])}</select><select aria-label="Type" id="type">${options(["All types", ...types])}</select></div><div id="results" class="grid"></div>`;
  const show = () =>
    ($("#results").innerHTML =
      jobs
        .filter(
          (j) =>
            j.state === "Open" &&
            JSON.stringify(j)
              .toLowerCase()
              .includes($("#search").value.toLowerCase()) &&
            ["department", "workplace", "type"].every(
              (k) =>
                !$("#" + k).selectedIndex ||
                $("#" + k).value === (j[k] || j.details[k]),
            ),
        )
        .map(
          (j) =>
            `<article class="card"><div>${tag(j.department, 1)}</div><h2>${esc(j.title)}</h2><p>${esc([j.details.location, j.details.workplace, j.details.type].join(" · "))}</p><b>${esc(j.details.pay)}</b>${btn("View position " + icon("right-arrow-alt"), "job", j.id)}</article>`,
        )
        .join("") || empty("No open positions match right now."));
  document.querySelectorAll(".filters>*").forEach((el) => (el.oninput = show));
  show();
}

let folders = [],
  folder = "all",
  searchFiles = "",
  fileCategory = "",
  sortFiles = "Newest",
  storageReady = false;
const typesOfFiles = {
  pdf: "application/pdf",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  txt: "text/plain",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
};
const folderIcon =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M2 5a2 2 0 0 1 2-2h5l3 3h8a2 2 0 0 1 2 2v1H2zm0 6h20v8a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2z"/></svg>';
const fileExt = (r) =>
    r.file_path ? r.file_path.split(".").pop().toLowerCase() : "txt",
  folderName = (id) => folders.find((f) => f.id === id)?.name || "Unfiled";
const fileSize = (n) =>
  n > 1048576 ? (n / 1048576).toFixed(1) + " MB" : Math.ceil(n / 1024) + " KB";
const fileItem = (id) => resources.find((r) => r.id === id);
const folderOptions = (id) =>
  `<label>Folder<select name="folder_id"><option value="">Unfiled</option>${folders.map((f) => `<option value="${f.id}" ${id === f.id ? "selected" : ""}>${esc(f.name)}</option>`).join("")}</select></label>`;
const categories = () => [
  ...new Set([
    "Policy",
    "Benefits",
    "Training",
    "Manual",
    "Form",
    "University programs",
    "Other",
    ...resources.map((r) => r.category),
  ]),
];
function library() {
  if (
    folder !== "all" &&
    folder !== "none" &&
    !folders.some((f) => f.id === folder)
  )
    folder = "all";
  const count = (id) =>
    resources.filter((r) => id === "all" || (r.folder_id || "none") === id)
      .length;
  const tabs = [
    { id: "all", name: "All resources" },
    { id: "none", name: "Unfiled" },
    ...folders,
  ];
  return `<section id="files"><div class="split"><div><h2>Resource library</h2><small>${folders.length} folder${folders.length===1?'':'s'} · ${resources.length} resource${resources.length===1?'':'s'}</small></div>${staff() && storageReady ? `<div class="row">${btn(icon("plus") + " New folder", "Folder")}${btn(icon("plus") + " Add resource", "Resource", "", "primary")}</div>` : ""}</div>${!storageReady && staff() ? '<p class="error">Folders are unavailable. Check INSTALL-RESOURCES.sql and refresh.</p>' : ""}
 <div class="shelves">${tabs.map((f) => btn(`${f.id === "all" ? icon("news") : folderIcon}<span>${esc(f.name)}</span><small>${count(f.id)}</small>`, "Shelf", f.id, folder === f.id ? "active" : "")).join("")}</div>
 <div class="split"><h3>${esc(tabs.find((f) => f.id === folder).name)}</h3>${staff() && folders.some((f) => f.id === folder) ? `<div class="row">${btn("Rename", "Folder", folder)}${!count(folder) ? btn("Remove empty folder", "RemoveFolder", folder, "danger") : ""}</div>` : ""}</div>
 <div class="row filters"><input id="fileSearch" type="search" aria-label="Search this folder" placeholder="Search titles, file names or notes" value="${esc(searchFiles)}"><select id="fileCategory" aria-label="Resource category"><option value="">All categories</option>${options(categories(), fileCategory)}</select><select id="fileSort" aria-label="Sort resources">${options(["Newest", "Oldest", "A–Z"], sortFiles)}</select></div>
 <div id="fileRows">${fileRows()}</div></section>`;
}
function fileRows() {
  let rows = resources.filter(
    (r) =>
      (folder === "all" || (r.folder_id || "none") === folder) &&
      (!fileCategory || r.category === fileCategory) &&
      [r.title, r.filename, r.body]
        .join(" ")
        .toLowerCase()
        .includes(searchFiles.toLowerCase().trim()),
  );
  if (sortFiles === "Oldest") rows.reverse();
  if (sortFiles === "A–Z") rows.sort((a, b) => a.title.localeCompare(b.title));
  return (
    rows
      .map(
        (r) =>
          `<article class="line docrow"><div class="docinfo"><span class="doctype">${esc(fileExt(r).toUpperCase())}</span><div><b>${esc(r.title)}</b><small>${esc(folderName(r.folder_id))} · ${esc(r.category)} · ${new Date(r.created).toLocaleDateString()}${r.bytes ? " · " + fileSize(r.bytes) : ""}</small>${staff() ? `<div>${tag(r.audience || "Employees", r.audience === "HR only" ? 3 : 1)}</div>` : ""}</div></div><div class="row">${!r.file_path || ["pdf", "png", "jpg", "jpeg", "webp", "txt"].includes(fileExt(r)) ? btn("View", "FileView", r.id) : btn("Details", "FileView", r.id)}${btn("Download", "FileDownload", r.id, "dl")}${staff() && storageReady ? btn("Edit / move", "Resource", r.id) : ""}</div></article>`,
      )
      .join("") ||
    empty(
      searchFiles || fileCategory
        ? "No matches. Try another search or category."
        : "No resources here yet.",
    )
  );
}
document.addEventListener("input", (e) => {
  if (!["fileSearch", "fileCategory", "fileSort"].includes(e.target.id)) return;
  searchFiles = $("#fileSearch").value;
  fileCategory = $("#fileCategory").value;
  sortFiles = $("#fileSort").value;
  $("#fileRows").innerHTML = fileRows();
});
function fileForm(c, id) {
  const existing = fileItem(id);
  if (c === "Folder") {
    pop(
      id ? "Rename folder" : "New folder",
      form(
        c,
        id,
        field(
          "name",
          "Folder name",
          "text",
          true,
          id ? folderName(id) : "",
        ).replace('maxlength="300"', 'maxlength="80"'),
        id ? "Rename" : "Create folder",
      ),
    );
    return;
  }
  pop(
    existing ? "Edit or move resource" : "Add resource",
    form(
      c,
      id,
      field("title", "Title", "text", true, existing?.title) +
        field("category", "Category", categories(), true, existing?.category) +
        folderOptions(existing ? existing.folder_id : folder) +
        field(
          "audience",
          "Who can view this?",
          ["HR only", "Employees"],
          true,
          existing?.audience,
        ) +
        `<small class="wide">Employees includes all hires with onboarding access. Folder names are visible when a resource is shared.</small>` +
        (existing
          ? `<small>${esc(existing.filename || "Text post")}</small>`
          : `<label class="wide">File · up to 20 MB<input type="file" name="attachment" accept=".pdf,.txt,.png,.jpg,.jpeg,.webp,.docx,.pptx,.xlsx"></label><small class="wide">PDFs, text and images support browser viewing. Office documents are download only.</small>`) +
        field("body", "Notes or text post", "area", false, existing?.body),
      "Save resource",
    ),
  );
}
async function saveFile(c, id, p) {
  if (!staff() || !storageReady)
    throw Error("HR access and resource setup required.");
  if (c === "Folder") {
    const name = p.name.trim();
    if (!name) throw Error("Enter a folder name.");
    const q = db.from("hr_folders");
    const data = await get(
      (id ? q.update({ name }).eq("id", id) : q.insert({ name }))
        .select("id")
        .single(),
    );
    folder = data.id;
  } else {
    const { attachment, ...item } = p;
    item.title = item.title.trim();
    item.folder_id = item.folder_id || null;
    if (
      !item.title ||
      (!item.body.trim() && !attachment?.size && !fileItem(id)?.file_path)
    )
      throw Error("Provide a title and either a file or text.");
    if (id)
      await get(
        db.from("hr_resources").update(item).eq("id", id).select("id").single(),
      );
    else {
      if (attachment?.size) {
        const ext = attachment.name.split(".").pop().toLowerCase();
        if (!Object.hasOwn(typesOfFiles, ext) || attachment.size > 20971520)
          throw Error("Choose a supported file up to 20 MB.");
        item.file_path = user.id + "/" + crypto.randomUUID() + "." + ext;
        item.filename = attachment.name;
        item.bytes = attachment.size;
        await get(
          db.storage
            .from("metlabs-resources")
            .upload(item.file_path, attachment, {
              contentType: typesOfFiles[ext],
              upsert: false,
            }),
        );
      }
      await get(db.from("hr_resources").insert({ ...item, author: user.id }));
    }
    folder = item.folder_id || "none";
  }
  searchFiles = fileCategory = "";
  modal.close();
  await load();
  toast("Saved");
}
const viewer = document.createElement("dialog");
viewer.id = "fileViewer";
document.body.append(viewer);
let previewURL = "",
  generation = 0;
viewer.addEventListener("close", () => {
  generation++;
  if (previewURL) URL.revokeObjectURL(previewURL);
  previewURL = "";
  viewer.replaceChildren();
});
async function fileOpen(r, view) {
  const ext = fileExt(r),
    name = r.filename || r.title + ".txt",
    preview = ["txt", "png", "jpg", "jpeg", "webp", "pdf"].includes(ext);
  const ticket = view ? ++generation : generation;
  if (view) {
    viewer.innerHTML = `<div class="split"><h2>${esc(r.title)}</h2><button type="button" id="closeViewer">Close</button></div><div class="split"><small>${esc(name)}</small>${btn("Download", "FileDownload", r.id, "dl")}</div><p class="pre">${esc(r.body)}</p><div id="fileContent"></div>`;
    $("#closeViewer").onclick = () => viewer.close();
    viewer.showModal();
    if (!r.file_path) return;
    $("#fileContent").textContent = preview
      ? "Opening file…"
      : "Download this document to open it in its Office application.";
    if (!preview) return;
  }
  try {
    const data = r.file_path
      ? await get(db.storage.from("metlabs-resources").download(r.file_path))
      : new Blob([r.body], { type: "text/plain" });
    if (view && (!viewer.open || ticket !== generation)) return;
    if (!view) {
      const a = document.createElement("a");
      a.href = URL.createObjectURL(data);
      a.download = name;
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 60000);
      return;
    }
    const dest = $("#fileContent");
    if (ext === "txt") {
      dest.textContent = await data.text();
      dest.className = "pre";
      return;
    }
    previewURL = URL.createObjectURL(
      new Blob([data], { type: typesOfFiles[ext] }),
    );
    const el = document.createElement(ext === "pdf" ? "iframe" : "img");
    el.src = previewURL;
    el.title = el.alt = r.title;
    dest.replaceChildren(el);
  } catch (e) {
    if (viewer.open)
      $("#fileContent").textContent =
        "Unable to retrieve this file. Refresh and verify your access.";
    else throw e;
  }
}

function row(a) {
  return `<div class="line split"><div class="row">${initials(a)}<div><b>${esc(a.profile.name)}</b><small>${esc(job(a.job)?.title)} ${a.stage === "Interview" && a.meeting ? " · " + when(a.meeting.time) : ""}</small></div></div><div class="row">${tag(a.stage, stages.indexOf(a.stage))}${btn("View", "detail", a.id)}</div></div>`;
}
function view() {
  let el = $("#view"),
    list = team(),
    active = list.filter((a) => stages.indexOf(a.stage) < 6),
    meet = byStage("Interview").sort(
      (a, b) => new Date(a.meeting.time) - new Date(b.meeting.time),
    ),
    hires = byStage("Hired");
  if (page === "Payroll Center") {
    payrollView();
    return;
  }
  if (page === "Overview") {
    let stats = [
      [
        "Open positions",
        jobs.filter((j) => j.state === "Open").length,
        "Positions",
      ],
      ["Active applicants", active.length, "Applicants"],
      ["Interviews", meet.length, "Interviews"],
      ["Offers pending", byStage("Offer").length, "Offers"],
    ];
    let upcoming = meet.filter((a) => new Date(a.meeting.time) > new Date());
    el.innerHTML = `<div class="stats">${stats.map(([n, v, k]) => btn(`<div class="split">${n}${icon(navs[k])}</div><strong>${v}</strong>`, "page", k, "metric")).join("")}</div><div class="pair"><section><div class="split"><h2>Hiring pipeline</h2>${btn("Open board", "page", "Applicants")}</div>${stages
      .slice(0, 6)
      .map(
        (s) =>
          `<div class="split"><small>${s}</small><b>${byStage(s).length}</b></div><div class="bar"><i style="width:${(100 * byStage(s).length) / (active.length || 1)}%"></i></div>`,
      )
      .join(
        "",
      )}</section><section><h2>Upcoming interviews</h2><p>Times shown in your local time zone</p>${upcoming.slice(0, 3).map(row).join("") || empty("No upcoming interviews.")}</section></div><section><div class="split"><h2>Recent applications</h2>${btn("All applicants", "page", "Applicants")}</div>${list.slice(0, 5).map(row).join("") || empty("Applications will appear here.")}</section>`;
    return;
  }
  if (page === "Positions") {
    el.innerHTML =
      "<section><h2>Position requests & postings</h2>" +
      jobs
        .map(
          (j) =>
            `<div class="line split"><div><b>${esc(j.title)}</b><small>${esc(j.department)} · ${esc(j.details.pay)}</small></div><div class="row">${tag(j.state, j.state === "Open" ? 1 : 3)}${btn("Review", "job", j.id)}</div></div>`,
        )
        .join("") +
      "</section>";
    return;
  }
  if (page === "Applicants") {
    el.innerHTML = `<p>Drag a card to the next stage or open it for actions. Interviews and offers require details.</p><div class="row filters"><input id="find" aria-label="Find applicant" placeholder="Search applicants" value="${esc(filter)}"><select id="jobFilter" aria-label="Filter position"><option value="">All positions</option>${jobs.map((j) => `<option value="${j.id}" ${jobFilter === j.id ? "selected" : ""}>${esc(j.title)}</option>`).join("")}</select><select id="statusFilter" aria-label="Filter stage"><option value="">Pipeline</option>${options(stages, statusFilter)}</select></div><div id="board"></div>`;
    function board() {
      let subset = list.filter(
        (a) =>
          (!jobFilter || jobFilter === a.job) &&
          (a.profile.name + " " + a.profile.email)
            .toLowerCase()
            .includes(filter.toLowerCase()),
      );
      $("#board").innerHTML = `<div class="board">${(statusFilter
        ? [statusFilter]
        : stages.slice(0, 6)
      )
        .map((s, i) => {
          let items = subset.filter((a) => a.stage === s);
          return `<div class="lane" data-lane="${s}"><div class="split"><b>${s}</b>${tag(items.length, i)}</div>${items.map((a) => btn(`${initials(a)}<h3>${esc(a.profile.name)}</h3><small>${esc(job(a.job)?.title)}</small><small>${when(a.created).split(",").slice(0, 2).join(",")}</small>`, "detail", a.id).replace("<button", '<button draggable="true"')).join("")}</div>`;
        })
        .join("")}</div>`;
    }
    $("#find").oninput = (e) => {
      filter = e.target.value;
      board();
    };
    $("#jobFilter").onchange = (e) => {
      jobFilter = e.target.value;
      board();
    };
    $("#statusFilter").onchange = (e) => {
      statusFilter = e.target.value;
      board();
    };
    board();
    return;
  }
  if (page === "Policies & benefits") {
    el.innerHTML = library();
    return;
  }
  if (page === "Reports") {
    let report = (name, rows) =>
      "<section><h2>" +
      name +
      '</h2><div class="line split"><small>Department</small><small>Applications / Offers made / Hired</small></div>' +
      departments
        .map((d) => {
          let group = rows.filter((a) => job(a.job)?.department === d);
          return group.length
            ? '<div class="line split"><b>' +
                d +
                "</b><span>" +
                group.length +
                " / " +
                group.filter((a) => a.terms).length +
                " / " +
                group.filter((a) => a.employee).length +
                "</span></div>"
            : "";
        })
        .join("") +
      "</section>";
    el.innerHTML =
      report("All positions", list) +
      report(
        "Internships, co-ops & fellowships",
        list.filter((a) => types.slice(2).includes(job(a.job)?.details.type)),
      ) +
      "<p>Counts include all available applications, including closed openings. Offers include accepted and declined offers.</p>";
    return;
  }
  if (page === "Activity") {
    el.innerHTML =
      "<section><h2>Hiring history</h2>" +
      logs
        .map(
          (l) =>
            `<div class="line"><small>${esc(job(l.job)?.title)} · ${esc(app(l.app)?.profile.name)} · Staff or candidate ID ${short(l.actor)}</small>${events(l)}</div>`,
        )
        .join("") +
      "</section>";
    return;
  }
  if (page === "Time off") {
    el.innerHTML =
      "<section>" +
      logs
        .filter((l) => l.action === "Time off")
        .map(
          (l) =>
            `<b>${esc(app(l.app)?.profile.name)}</b>${events(l)}${btn("View request", "detail", l.app)}`,
        )
        .join("") +
      "</section>";
    return;
  }
  let rows =
    page === "Interviews"
      ? meet
      : page === "Offers"
        ? list.filter((a) => a.terms)
        : page === "Onboarding"
          ? [
              ...byStage("Accepted"),
              ...hires.filter(
                (a) => Object.keys(a.employee.tasks).length < tasks.length,
              ),
            ]
          : hires;
  el.innerHTML =
    "<section>" +
    (rows.map(row).join("") || empty("No records in this view yet.")) +
    "</section>";
}

function position(j) {
  let d = j.details,
    actions = staff()
      ? {
          Requested: hasHiringRole() ? ["Approve", "Decline request"] : [],
          Approved: staff() ? ["Publish"] : [],
          Open: staff() ? ["Close"] : [],
        }[j.state] || []
      : ["Apply"];
  pop(
    j.title,
    `${tag(j.department, 1)} ${tag(j.state)}<p>${esc([d.type, d.workplace, d.location].join(" · "))}</p><b>${esc(d.pay)}</b><p class="pre">${esc(d.description)}</p><h3>Application question</h3><p>${esc(d.question)}</p><div class="row">${actions.map((x, i) => btn(x, x, j.id, i ? "" : "primary")).join("")}</div>`,
  );
}
function detail(a) {
  let h = staff(),
    p = a.profile,
    j = job(a.job),
    s = a.stage,
    id = a.id,
    L = history(a).filter((l) => h || l.shared),
    b = (c, t = c, k = "") => btn(t, c, id, k),
    next = {
      New: "Screening",
      Screening: "Schedule",
      Interview: "Final review",
      "Final review": hasHiringRole() ? "Offer" : "",
      Accepted: hasHiringRole() ? "Hire" : "",
    }[s];
  let html = `<div class="row">${tag(s, 1)} ${tag("ML-" + short(id))}</div><p>${esc(j.title)} · ${esc(j.department)}</p>`;
  if (h)
    html += `<div class="row">${next ? b(next, next === "Hire" ? "Convert to employee" : next === "Schedule" ? "Schedule interview" : next === "Offer" ? "Create offer" : "Move to " + next, "primary") : ""}${s === "Interview" ? b("Schedule", "Reschedule") : ""}${["Interview", "Final review"].includes(s) ? b("Score", "Evaluate") : ""}${b("Note", "Internal note")}${staff() && stages.indexOf(s) < 4 ? b("Reject", "Reject", "danger") : ""}</div>`;
  else if (stages.indexOf(s) < 6)
    html += b("Withdraw", "Withdraw application", "danger");
  html += `<details ${h ? "open" : ""}><summary>Application details</summary>${["email", "phone", "city", "education", "experience", "portfolio", "answer", "cover"].map((k) => (p[k] ? `<p class="pre"><b>${k === "answer" ? esc(j.details.question) : k.toUpperCase()}</b><br>${esc(p[k])}</p>` : "")).join("")}${p.resume ? b("Resume", "Download résumé PDF") : ""}</details>`;
  if (a.meeting && s === "Interview")
    html += `<section><h3>Interview · ${when(a.meeting.time)}</h3>${esc(a.meeting.place)}<p class="pre">${esc(a.meeting.instructions)}</p></section>`;
  if (a.terms)
    html += `<section><h3>Conditional offer</h3><b>${esc(a.terms.pay)} · Start ${esc(a.terms.start)}</b><p class="pre">${esc(a.terms.letter)}</p>${!h && s === "Offer" ? b("Accept", "Accept offer", "primary") + " " + b("Decline", "Decline offer") : tag(s)}</section>`;
  if (a.employee) {
    let e = a.employee;
    html += `<section><h3>${esc(e.number)} · Onboarding</h3><p>Supervisor ${esc(e.supervisor)} · Start ${esc(e.start)}</p>${tasks.map((t) => `<div class="line split">${t}${t.endsWith("days") ? " · " + new Date(Date.parse(e.start) + parseInt(t) * 86400000).toISOString().slice(0, 10) : ""} ${e.tasks[t] ? tag("Done " + e.tasks[t], 1) : h ? btn("Complete", "Task", id + "|" + t) : tag("Pending", 3)}</div>`).join("")}<div class="row">${h ? b("Performance review") + " " + b("Certification") : b("Time off", "Request time off")}</div></section>`;
    if (!h) html += library();
    if (h && hasHiringRole())
      for (let l of L.filter(
        (l) =>
          l.action === "Time off" &&
          !L.some(
            (x) => x.action.startsWith("Leave ") && x.details.request === l.id,
          ),
      ))
        html +=
          events(l) +
          btn("Approve leave", "Leave approved", id + "|" + l.id) +
          " " +
          btn("Decline leave", "Leave declined", id + "|" + l.id);
  }
  html +=
    b("Message", h ? "Message candidate" : "Message HR") +
    `<h3 style="margin-top:18px">${h ? "Application history" : "Updates"}</h3>${L.map(events).join("")}`;
  pop(h ? p.name : j.title, html);
}
function openForm(c, id) {
  let a = app(id),
    j = job(id),
    f = field,
    html = "",
    label = c;
  if (c === "Request") {
    html =
      f("title", "Position title") +
      f("department", "Department", departments) +
      f("location", "City / region") +
      f("workplace", "Workplace", places) +
      f("type", "Employment", types) +
      f("pay", "Pay range and unit") +
      f("description", "Public responsibilities and qualifications", "area") +
      f("question", "Application question", "area");
    label = "Submit position request";
  } else if (c === "Apply") {
    if (!user) {
      intent = id;
      login();
      return;
    }
    html =
      `<p class="wide">${esc(j.title)} · ${esc(user.email)}<br>Only share relevant application materials. Do not include banking, health or government ID information.</p>` +
      f("name", "Full name") +
      f("phone", "Phone", "tel", false) +
      f("city", "Location preference", "text", false) +
      f("portfolio", "Portfolio or LinkedIn", "url", false) +
      f("education", "Education, training or coursework", "area", false) +
      f("experience", "Experience, skills or projects", "area") +
      f("answer", j.details.question, "area") +
      f("cover", "Cover letter (optional)", "area", false) +
      f("resume", "Résumé PDF · optional, up to 5 MB", "file", false) +
      `<label class="wide"><span><input type="checkbox" required> I have reviewed my information and agree to share it with Met Labs for hiring.</span></label>`;
    label = "Submit application";
  } else if (c === "Schedule") {
    html =
      f("time", "Local date and time", "datetime-local") +
      f("place", "Meeting location or link") +
      f("instructions", "Interview instructions and assessment", "area", false);
    label = "Post interview to portal";
  } else if (c === "Score") {
    html =
      rubric
        .map((n, i) =>
          f("s" + (i + 1), n + " / " + max[i], "number").replace(
            'type="number"',
            `type="number" min="0" max="${max[i]}"`,
          ),
        )
        .join("") +
      `<strong id="total">0 / 100</strong>` +
      f("evidence", "Job-related evidence for ratings", "area");
    label = "Submit private evaluation";
  } else if (c === "Offer") {
    html =
      f("pay", "Compensation and unit", "text", true, job(a.job).details.pay) +
      f("start", "Proposed start", "date") +
      f("letter", "Conditional offer letter, terms and next steps", "area");
    label = "Send offer to portal";
  } else if (c === "Hire") {
    html =
      f("supervisor", "Supervisor") +
      f("start", "Start date", "date", true, a.terms.start) +
      `<label class="wide"><span><input type="checkbox" name="cleared" value="yes" required> Pre-employment requirements have been completed. Create the HR record and onboarding checklist. System privileges are assigned separately.</span></label>`;
  } else if (c === "Time off") {
    html = f("start", "First day", "date") + f("end", "Last day", "date");
  } else if (c === "Certification") {
    html =
      f("title", "Training or credential") +
      f("date", "Completed", "date") +
      f("expires", "Renewal", "date", false);
  } else if (["Message", "Note", "Performance review"].includes(c)) {
    html = f(
      "text",
      c === "Note"
        ? "Internal only"
        : c === "Message"
          ? "Portal message · visible to both parties"
          : "Shared employee review",
      "area",
    );
  } else return false;
  pop(c, form(c, id, html, label));
  return true;
}
async function submit(c, id, p = {}) {
  if (busy) return;
  busy = true;
  try {
    let result;
    if (c.startsWith("Pay")) {
      await payrollSubmit(c,id,p);
      return;
    }
    if (c === "Grant") {
      if (confirm("Grant full hiring access to " + p.uid.trim() + "?"))
        await manageAccess("grant", p.uid.trim());
      return;
    }
    if (c === "Folder" || c === "Resource") {
      await saveFile(c, id, p);
      return;
    }
    if (c === "Login" || c === "Signup") {
      let auth =
        c === "Login"
          ? await get(db.auth.signInWithPassword(p))
          : await get(db.auth.signUp(p));
      if (!auth.session) {
        modal.close();
        toast("Check your email to confirm, then return here to sign in.");
        return;
      }
    } else {
      if (c === "Apply" && p.resume instanceof File) {
        let file = p.resume;
        delete p.resume;
        if (file.size) {
          if (file.type !== "application/pdf" || file.size > 5242880)
            throw Error("Choose a PDF of 5 MB or less.");
          p.resume = user.id + "/" + crypto.randomUUID() + ".pdf";
          await get(db.storage.from("hr-resumes").upload(p.resume, file));
        }
      }
      if (c === "Schedule") p.time = new Date(p.time).toISOString();
      if (c === "Score")
        p.total = max.reduce((v, _, i) => v + Number(p["s" + (i + 1)]), 0);
      result = await get(
        db.rpc("hr_change", { cmd: c, target: id || null, p }),
      );
    }
    modal.close();
    await load();
    if ((c === "Login" || c === "Signup") && intent) {
      let chosen = intent;
      intent = null;
      position(job(chosen));
      return;
    }
    if (c === "Apply")
      pop(
        "Application submitted",
        `<p>Your reference is ML-${short(result)}. Check My applications for interviews, messages and decisions.</p>${link("candidate", "My applications")}`,
      );
    else if (app(id) && c !== "Login" && c !== "Signup" && c !== "Move")
      detail(app(id));
    else toast(c === "Login" || c === "Signup" ? "Signed in" : "Saved");
  } finally {
    busy = false;
  }
}
async function manageAccess(action_name = "list", person = null) {
  if (!staff() || role !== "Administrator") return;
  const rows = await get(db.rpc("hr_manage", { action_name, person }));
  pop(
    "Manage HR access",
    "<p>Operations administrators have automatic access. An HR Manager can see all applicants, issue offers and manage hires across departments.</p>" +
      form(
        "Grant",
        "",
        field("uid", "Confirmed account UID from Supabase Authentication"),
        "Grant HR Manager access",
      ) +
      '<h3 style="margin-top:22px">Assigned HR Managers</h3>' +
      (rows
        .map(
          (r) =>
            '<div class="split line"><div><b>' +
            esc(r.email) +
            "</b><small>" +
            esc(r.uid) +
            "</small></div>" +
            btn("Revoke", "Revoke", r.uid, "danger") +
            "</div>",
        )
        .join("") || empty("No additional HR Managers.")),
  );
}
async function action(c, id) {
  if (c.startsWith("Pay")) return payrollAction(c,id);
  if (c === "Shelf") {
    folder = id;
    searchFiles = fileCategory = "";
    $("#files").outerHTML = library();
    return;
  }
  if (c === "FileView" || c === "FileDownload")
    return fileOpen(fileItem(id), c === "FileView");
  if (c === "Folder" || c === "Resource") {
    if (staff()) fileForm(c, id);
    return;
  }
  if (c === "RemoveFolder") {
    if (staff() && confirm("Remove this empty folder?")) {
      await get(
        db.from("hr_folders").delete().eq("id", id).select("id").single(),
      );
      folder = "all";
      await load();
    }
    return;
  }
  if (c === "Access") return manageAccess();
  if (c === "Revoke") {
    if (confirm("Remove this HR Manager assignment?"))
      await manageAccess("revoke", id);
    return;
  }

  if (busy) return;
  if (c === "close") {
    intent = null;
    return modal.close();
  }
  if (c === "page") {
    page = id;
    if (page !== "Payroll Center") { ++payGeneration; payRuns=[]; payEntries=[]; payAudit=[]; }
    statusFilter = filter = jobFilter = "";
    return render();
  }
  if (c === "refresh") return load();
  if (c === "login" || c === "signup") return login(c === "signup");
  if (c === "logout") {
    await get(db.auth.signOut());
    location.reload();
    return;
  }
  if (c === "job") return position(job(id));
  if (c === "detail") return detail(app(id));
  if (c === "Resume") {
    let data = await get(
        db.storage.from("hr-resumes").download(app(id).profile.resume),
      ),
      a = document.createElement("a");
    a.href = URL.createObjectURL(data);
    a.download = "Resume-" + short(id) + ".pdf";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 30000);
    return;
  }
  if (c === "Task" || c.startsWith("Leave ")) {
    let [aid, v] = id.split("|");
    return submit(c, aid, { [c === "Task" ? "task" : "request"]: v });
  }
  if (c === "Screening" || c === "Final review")
    return submit("Move", id, { stage: c });
  if (openForm(c, id)) return;
  if (
    confirm(
      c +
        " · " +
        (job(id)?.title || app(id)?.profile.name) +
        "? This updates the portal.",
    )
  )
    return submit(c, id);
}
document.addEventListener("click", (e) => {
  let b = e.target.closest("[data-action]");
  if (b) action(b.dataset.action, b.dataset.id).catch(fail);
});
document.addEventListener("submit", (e) => {
  e.preventDefault();
  let f = e.target;
  submit(
    f.dataset.cmd,
    f.dataset.id,
    Object.fromEntries(new FormData(f)),
  ).catch(fail);
});
document.addEventListener("input", (e) => {
  if ($("#total"))
    $("#total").textContent =
      max.reduce(
        (v, _, i) => v + Number(modal.querySelector(`[name=s${i + 1}]`).value),
        0,
      ) + " / 100";
});
document.addEventListener("dragstart", (e) => {
  let b = e.target.closest("[draggable]");
  if (b) e.dataTransfer.setData("text/plain", b.dataset.id);
});
document.addEventListener("dragover", (e) => {
  let lane = e.target.closest(".lane");
  if (lane) {
    e.preventDefault();
    lane.classList.add("over");
  }
});
document.addEventListener("dragleave", (e) =>
  e.target.closest(".lane")?.classList.remove("over"),
);
document.addEventListener("drop", (e) => {
  let lane = e.target.closest(".lane");
  if (!lane) return;
  e.preventDefault();
  lane.classList.remove("over");
  let a = app(e.dataTransfer.getData("text/plain")),
    s = lane.dataset.lane;
  if (
    !a ||
    stages.indexOf(a.stage) + 1 !== stages.indexOf(s) ||
    s === "Accepted" ||
    !["Screening", "Interview", "Final review", "Offer"].includes(s)
  )
    return toast("Use the next stage. Only the candidate can accept an offer.");
  if (s === "Offer" && !hasHiringRole())
    return toast("Hiring access is required to issue offers.");
  action(s === "Interview" ? "Schedule" : s, a.id).catch(fail);
});

window.addEventListener("pageshow", (e) => {
  if (e.persisted) location.reload();
});
let validating = false;
async function validateHR() {
  if (!staff() || validating) return;
  validating = true;
  try {
    if ((await get(db.rpc("hr_role"))) !== role) throw Error();
  } catch {
    modal.close();
    modal.replaceChildren();
    viewer.close();
    root.replaceChildren();
    role = null;
    apps = [];
    jobs = [];
    logs = [];
    resources = [];
    ++payGeneration; payRuns=[]; payEntries=[]; payAudit=[]; paySelected="";
    location.reload();
  } finally {
    validating = false;
  }
}
window.addEventListener("focus", validateHR);
setInterval(validateHR, 30000);
load().catch((e) => {
  root.innerHTML = `<main><h2>Hiring portal unavailable</h2><p>${esc(e.message)}</p><p>Check the Supabase configuration and hiring migration.</p>${btn("Retry", "refresh")}</main>`;
});
