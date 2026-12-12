const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
let authToken = localStorage.getItem("learnly_token") || "";
let currentUser = null;
const api = async (url, options={}) => {
  const response = await fetch(url, { ...options, headers: { "Content-Type":"application/json", ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}), ...(options.headers||{}) } });
  const data = await response.json().catch(()=>({}));
  if (!response.ok) throw new Error(data.error || "Something went wrong.");
  return data;
};

let authMode = "login";
function setAuthMode(mode) {
  authMode = mode;
  const registering = mode === "register";
  $("#name-field").classList.toggle("hidden", !registering);
  $("#auth-name").required = registering;
  $("#auth-heading").innerHTML = registering ? 'Create your account<span>.</span>' : 'Welcome back<span>.</span>';
  $("#auth-subheading").textContent = registering ? "Start building better study habits today." : "Sign in to pick up where you left off.";
  $("#auth-submit").innerHTML = registering ? 'Create account <span>→</span>' : 'Sign in <span>→</span>';
  $("#show-login").classList.toggle("selected", !registering);
  $("#show-register").classList.toggle("selected", registering);
  $("#auth-password").autocomplete = registering ? "new-password" : "current-password";
  $("#auth-error").textContent = "";
}
function showApp(user) {
  currentUser = user;
  $("#auth-screen").classList.add("hidden");
  $("#app-shell").classList.remove("hidden");
  $("#header-avatar").textContent = (user.name || "S").trim().charAt(0).toUpperCase();
  const profile = $(".profile");
  if (profile) profile.querySelector("b").textContent = user.name || "Student";
  health(); loadHome();
}
function showAuth() {
  currentUser = null;
  $("#app-shell").classList.add("hidden");
  $("#auth-screen").classList.remove("hidden");
}
$("#show-login").addEventListener("click", () => setAuthMode("login"));
$("#show-register").addEventListener("click", () => setAuthMode("register"));
$("#auth-form").addEventListener("submit", async e => {
  e.preventDefault();
  const button = $("#auth-submit");
  button.disabled = true; button.textContent = "Please wait…";
  $("#auth-error").textContent = "";
  try {
    const payload = { email: $("#auth-email").value, password: $("#auth-password").value };
    if (authMode === "register") payload.name = $("#auth-name").value;
    const data = await api(`/api/auth/${authMode === "register" ? "register" : "login"}`, { method:"POST", body:JSON.stringify(payload) });
    authToken = data.token; localStorage.setItem("learnly_token", authToken);
    showApp(data.user); toast(authMode === "register" ? "Your account is ready!" : "Welcome back!");
  } catch (err) { $("#auth-error").textContent = err.message; }
  finally { button.disabled = false; setAuthMode(authMode); }
});
$("#logout-btn").addEventListener("click", () => {
  authToken = ""; localStorage.removeItem("learnly_token"); showAuth(); setAuthMode("login"); $("#auth-form").reset(); toast("You have been signed out.");
});
async function restoreSession() {
  if (!authToken) return showAuth();
  try { const data = await api("/api/auth/me"); showApp(data.user); }
  catch { authToken = ""; localStorage.removeItem("learnly_token"); showAuth(); }
}

function toast(message){const el=$("#toast");el.textContent=message;el.classList.add("show");setTimeout(()=>el.classList.remove("show"),2600)}
function go(view){$$(".page").forEach(p=>p.classList.add("hidden"));$(`#${view}-view`).classList.remove("hidden");$$(".nav-item").forEach(b=>b.classList.toggle("active",b.dataset.view===view));$("#crumb-title").textContent=({home:"Overview",tutor:"AI Tutor",notes:"My Notes",tasks:"Study Planner"})[view];if(view==="notes")loadNotes();if(view==="tasks")loadTasks();if(view==="home")loadHome()}
$$(".nav-item").forEach(b=>b.addEventListener("click",()=>go(b.dataset.view)));
$$("[data-go]").forEach(b=>b.addEventListener("click",()=>go(b.dataset.go)));
$("#today").textContent=new Intl.DateTimeFormat("en",{weekday:"long",month:"long",day:"numeric"}).format(new Date());
async function health(){try{const h=await api("/api/health");$("#db-dot").classList.toggle("off",h.database!=="connected");$("#db-status").textContent=h.database==="connected"?"MongoDB connected":"MongoDB offline";}catch{$("#db-dot").classList.add("off");$("#db-status").textContent="Server unavailable"}}
async function loadHome(){try{const tasks=await api("/api/tasks");const target=$("#home-tasks");target.innerHTML=tasks.slice(0,4).map(t=>`<div class="task-row ${t.completed?"done":""}"><input type="checkbox" ${t.completed?"checked":""} disabled><span>${escapeHtml(t.title)}</span></div>`).join("")||'<div class="empty">No tasks yet. Add one in your planner.</div>'}catch{$("#home-tasks").innerHTML='<div class="empty">Connect MongoDB to load your tasks.</div>'}}
function escapeHtml(s){return String(s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]))}
$("#chat-form").addEventListener("submit",async e=>{e.preventDefault();const input=$("#chat-input"),message=input.value.trim();if(!message)return;const area=$("#chat-messages");area.insertAdjacentHTML("beforeend",`<div class="user-message"><div>${escapeHtml(message)}</div></div>`);input.value="";area.insertAdjacentHTML("beforeend",'<div class="assistant-message" id="thinking"><div class="mini-ai">✧</div><div class="bubble">Thinking through that for you…</div></div>');area.scrollTop=area.scrollHeight;try{const data=await api("/api/chat",{method:"POST",body:JSON.stringify({message})});$("#thinking").outerHTML=`<div class="assistant-message"><div class="mini-ai">✧</div><div class="bubble">${escapeHtml(data.reply).replace(/\n/g,"<br>")}</div></div>`}catch(err){$("#thinking").outerHTML=`<div class="assistant-message"><div class="mini-ai">✧</div><div class="bubble">${escapeHtml(err.message)}</div></div>`}area.scrollTop=area.scrollHeight});
$$(".suggestions button").forEach(b=>b.addEventListener("click",()=>{$("#chat-input").value=b.textContent;$("#chat-input").focus()}));
$("#note-form").addEventListener("submit",async e=>{e.preventDefault();try{await api("/api/notes",{method:"POST",body:JSON.stringify({title:$("#note-title").value,content:$("#note-content").value})});$("#note-form").reset();toast("Note saved to MongoDB");loadNotes()}catch(err){toast(err.message)}});
async function loadNotes(){try{const notes=await api("/api/notes");$("#note-count").textContent=`${notes.length} notes`;$("#notes-list").innerHTML=notes.map(n=>`<article class="note-card"><h3>${escapeHtml(n.title)}</h3><p>${escapeHtml(n.content)}</p><button data-delete-note="${n._id}">Delete note</button></article>`).join("")||'<div class="empty">No notes yet. Save your first idea above.</div>';$$("[data-delete-note]").forEach(b=>b.addEventListener("click",async()=>{try{await api(`/api/notes/${b.dataset.deleteNote}`,{method:"DELETE"});loadNotes();toast("Note deleted")}catch(err){toast(err.message)}}))}catch(err){$("#notes-list").innerHTML=`<div class="empty">${escapeHtml(err.message)}</div>`}}
$("#task-form").addEventListener("submit",async e=>{e.preventDefault();try{await api("/api/tasks",{method:"POST",body:JSON.stringify({title:$("#task-title").value})});$("#task-form").reset();toast("Task added");loadTasks()}catch(err){toast(err.message)}});
async function loadTasks(){try{const tasks=await api("/api/tasks");$("#task-count").textContent=`${tasks.filter(t=>!t.completed).length} remaining · ${tasks.length} total`;$("#tasks-list").innerHTML=tasks.map(t=>`<div class="task-row ${t.completed?"done":""}"><input type="checkbox" data-task="${t._id}" ${t.completed?"checked":""}><span>${escapeHtml(t.title)}</span><button data-remove-task="${t._id}" style="margin-left:auto;border:0;background:none;color:#b6a3a3;cursor:pointer">×</button></div>`).join("")||'<div class="empty">Add your first study task above.</div>';$$("[data-task]").forEach(c=>c.addEventListener("change",async()=>{try{await api(`/api/tasks/${c.dataset.task}`,{method:"PATCH",body:JSON.stringify({completed:c.checked})});loadTasks()}catch(err){toast(err.message)}}));$$("[data-remove-task]").forEach(b=>b.addEventListener("click",async()=>{try{await api(`/api/tasks/${b.dataset.removeTask}`,{method:"DELETE"});loadTasks()}catch(err){toast(err.message)}}));}catch(err){$("#tasks-list").innerHTML=`<div class="empty">${escapeHtml(err.message)}</div>`}}
restoreSession();setInterval(()=>{if(authToken) health()},15000);