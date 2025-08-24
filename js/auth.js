// ========== Keys & Helpers ==========
const USERS_KEY = "app_users";
const CURRENT_USER_KEY = "current_user";
const STUDENTS_KEY = "students_data";
const ASSIGNMENTS_KEY = "assignments_list";

function loadJSON(key, fallback){ const v = localStorage.getItem(key); return v ? JSON.parse(v) : fallback; }
function saveJSON(key, obj){ localStorage.setItem(key, JSON.stringify(obj)); }

// ========== Auth ==========
document.getElementById("registerForm")?.addEventListener("submit", e => {
  e.preventDefault();
  const username = document.getElementById("reg-username").value.trim();
  const password = document.getElementById("reg-password").value;
  const role = document.getElementById("reg-role").value;

  const users = loadJSON(USERS_KEY, {});
  if (users[username]) return alert("Username already taken");
  users[username] = { username, password, role };
  saveJSON(USERS_KEY, users);
  alert("Registered successfully!");
  window.location.href = "index.html";
});

document.getElementById("loginForm")?.addEventListener("submit", e => {
  e.preventDefault();
  const username = document.getElementById("login-username").value.trim();
  const password = document.getElementById("login-password").value;
  const role = document.getElementById("login-role").value;

  const users = loadJSON(USERS_KEY, {});
  const user = users[username];
  if (user && user.password === password && user.role === role) {
    localStorage.setItem(CURRENT_USER_KEY, username);
    if (role === "teacher") window.location.href = "teacher.html";
    else window.location.href = "student.html";
  } else alert("Invalid credentials!");
});

function logout(){ localStorage.removeItem(CURRENT_USER_KEY); window.location.href = "index.html"; }
window.logout = logout;

// ========== Section helper ==========
function showSection(id){
  document.querySelectorAll('.content-section').forEach(s => s.classList.remove('active'));
  document.getElementById(id)?.classList.add('active');
}
window.showSection = showSection;

// ========== Risk Engine ==========
// Success Index = 0..100 (higher is better)
// Weights: Marks 70%, Attendance 30%
// Risk % = 100 - SuccessIndex
function successIndex(student){
  const m = Number(student.marks)||0, a = Number(student.attendance)||0;
  return Math.round(0.7*m + 0.3*a);
}
function riskPercent(student){ return Math.max(0, 100 - successIndex(student)); }
function riskBandFromIdx(idx){ // idx is success index
  if (idx < 40) return "High";
  if (idx < 70) return "Medium";
  return "Low";
}
function riskBadgeClass(level){
  return level === "High" ? "badge-high" : level === "Medium" ? "badge-medium" : "badge-low";
}

// ========== Student Init ==========
let myLineChart = null, myRiskChart = null;

function initIfStudentPage(){
  const cu = localStorage.getItem(CURRENT_USER_KEY);
  if (!cu) return window.location.href = "index.html";
  const users = loadJSON(USERS_KEY, {});
  if (!users[cu] || users[cu].role !== "student") return window.location.href = "index.html";

  document.getElementById("stu-username").innerText = cu;
  document.getElementById("profile-username").innerText = cu;

  const students = loadJSON(STUDENTS_KEY, []);
  const me = students.find(s => s.name === cu);

  if (me){
    document.getElementById("stu-marks").innerText = me.marks;
    document.getElementById("stu-attendance").innerText = me.attendance + "%";
  }else{
    document.getElementById("stu-marks").innerText = "No data";
    document.getElementById("stu-attendance").innerText = "No data";
  }

  renderClassPerformanceForStudent();
  renderStudentProgressChart(cu);
  renderStudentRisk(me);

  // Chatbot boot
  chatbotBoot("student", cu);
}

function renderClassPerformanceForStudent(){
  const students = loadJSON(STUDENTS_KEY, []);
  const avgM = students.length ? Math.round(students.reduce((s,x)=>s+x.marks,0)/students.length) : 0;
  const avgA = students.length ? Math.round(students.reduce((s,x)=>s+x.attendance,0)/students.length) : 0;
  const perf = Math.round((avgM + avgA)/2);
  const el = document.getElementById("class-performance");
  if (el) el.innerText = `${perf}% (Avg)`;
}

function renderStudentProgressChart(username){
  const students = loadJSON(STUDENTS_KEY, []);
  const me = students.find(s => s.name === username);
  const ctx = document.getElementById("myLineChart");
  if (!ctx || !me) { const t = document.getElementById("stu-prediction"); if(t) t.innerText="No data yet."; return; }

  const hist = me.history && me.history.length ? me.history : [{marks: me.marks, hours: me.hours, date: new Date().toISOString()}];
  const labels = hist.map(h => new Date(h.date).toLocaleDateString());
  const data = hist.map(h => h.marks);

  if (myLineChart) myLineChart.destroy();
  myLineChart = new Chart(ctx, { type:'line', data:{ labels, datasets:[{ label:'Your Marks', data, fill:false }] }, options:{ responsive:true } });

  const idx = successIndex(me);
  const txt = idx < 40 ? "Poor" : idx < 70 ? "Average" : "Good";
  document.getElementById("stu-prediction").innerText = `Prediction: ${idx}% - ${txt}`;
}

function renderStudentRisk(me){
  const ctx = document.getElementById("myRiskChart");
  const txt = document.getElementById("myRiskText");
  if (!ctx || !txt) return;
  if (!me){ txt.innerHTML = `<span class="risk-badge badge-medium">Add your data via teacher to see risk</span>`; return; }

  const idx = successIndex(me);
  const risk = 100 - idx;
  const level = riskBandFromIdx(idx);

  if (myRiskChart) myRiskChart.destroy();
  myRiskChart = new Chart(ctx, {
    type:'doughnut',
    data:{ labels:['Risk','Remaining'], datasets:[{ data:[risk, 100-risk] }] },
    options:{ cutout:'60%', plugins:{ legend:{ display:false } } }
  });

  txt.innerHTML = `<span class="risk-badge ${riskBadgeClass(level)}">${level} Risk • ${risk}%</span>`;
}

// ========== Teacher Init ==========
let marksBarChart=null, attendancePieChart=null, riskChart=null, singleStudentChart=null;

function initIfTeacherPage(){
  const cu = localStorage.getItem(CURRENT_USER_KEY);
  if (!cu) return window.location.href = "index.html";
  const users = loadJSON(USERS_KEY, {});
  if (!users[cu] || users[cu].role !== "teacher") return window.location.href = "index.html";

  refreshStudentTable();
  refreshStatsAndCharts();
  chatbotBoot("teacher", cu);
}

// Add/Edit student
document.getElementById("studentDataForm")?.addEventListener("submit", e => {
  e.preventDefault();
  const name = document.getElementById("studentName").value.trim();
  const marks = Number(document.getElementById("studentMarks").value);
  const hours = Number(document.getElementById("studentHours").value);
  const attendance = Number(document.getElementById("studentAttendance").value);
  const editIndex = document.getElementById("editIndex").value;

  let students = loadJSON(STUDENTS_KEY, []);
  if (editIndex === ""){
    students.push({ name, marks, hours, attendance, history:[{marks, hours, date: new Date().toISOString()}] });
  }else{
    const idx = Number(editIndex);
    if (students[idx]){
      students[idx].name = name;
      students[idx].marks = marks;
      students[idx].hours = hours;
      students[idx].attendance = attendance;
      students[idx].history = students[idx].history || [];
      students[idx].history.push({marks, hours, date: new Date().toISOString()});
    }
    document.getElementById("editIndex").value = "";
  }
  saveJSON(STUDENTS_KEY, students);
  e.target.reset();
  refreshStudentTable();
  refreshStatsAndCharts();
});

function refreshStudentTable(){
  const tbody = document.querySelector("#studentTable tbody");
  if (!tbody) return;
  tbody.innerHTML = "";
  const students = loadJSON(STUDENTS_KEY, []);
  document.getElementById("totalStudents").innerText = students.length;

  students.forEach((s, idx) => {
    const idxScore = successIndex(s);
    const level = riskBandFromIdx(idxScore);
    const badge = `<span class="risk-badge ${riskBadgeClass(level)}">${level}</span>`;
    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td>${s.name}</td>
      <td>${s.marks}</td>
      <td>${s.hours}</td>
      <td>${s.attendance}%</td>
      <td>${badge}</td>
      <td>
        <button onclick="editStudent(${idx})">Edit</button>
        <button onclick="deleteStudent(${idx})">Delete</button>
        <button onclick="viewStudent(${idx})">View</button>
      </td>
    `;
    tbody.appendChild(tr);
  });
}

function editStudent(idx){
  const s = loadJSON(STUDENTS_KEY, [])[idx];
  if (!s) return;
  document.getElementById("studentName").value = s.name;
  document.getElementById("studentMarks").value = s.marks;
  document.getElementById("studentHours").value = s.hours;
  document.getElementById("studentAttendance").value = s.attendance;
  document.getElementById("editIndex").value = idx;
  showSection('add-student');
}
function deleteStudent(idx){
  if (!confirm("Delete this student?")) return;
  let students = loadJSON(STUDENTS_KEY, []);
  students.splice(idx,1);
  saveJSON(STUDENTS_KEY, students);
  refreshStudentTable();
  refreshStatsAndCharts();
}
function viewStudent(idx){
  const s = loadJSON(STUDENTS_KEY, [])[idx];
  if (!s) return;
  showSection('student-view');
  document.getElementById("singleStudentDetail").innerHTML = `
    <h3>${s.name}</h3>
    <p>Marks: ${s.marks}</p>
    <p>Hours: ${s.hours}</p>
    <p>Attendance: ${s.attendance}%</p>
    <p>Success Index: ${successIndex(s)} | Risk: ${riskPercent(s)}%</p>
  `;
  renderSingleStudentChart(s);
}
window.editStudent = editStudent;
window.deleteStudent = deleteStudent;
window.viewStudent = viewStudent;

function renderSingleStudentChart(student){
  const ctx = document.getElementById("singleStudentChart");
  if (!ctx) return;
  const history = student.history && student.history.length ? student.history :
    [{marks: student.marks, hours: student.hours, date: new Date().toISOString()}];
  const labels = history.map(h => new Date(h.date).toLocaleDateString());
  const data = history.map(h => h.marks);
  if (singleStudentChart) singleStudentChart.destroy();
  singleStudentChart = new Chart(ctx, { type:'line', data:{ labels, datasets:[{ label:`${student.name} Marks`, data, fill:false }] }, options:{ responsive:true } });
}

function refreshStatsAndCharts(){
  const students = loadJSON(STUDENTS_KEY, []);
  const avgMarks = students.length ? Math.round(students.reduce((s,x)=>s+x.marks,0)/students.length) : 0;
  const avgAttendance = students.length ? Math.round(students.reduce((s,x)=>s+x.attendance,0)/students.length) : 0;

  // Marks Bar
  const ctx1 = document.getElementById("marksBarChart");
  if (ctx1){
    const labels = students.map(s => s.name);
    const data = students.map(s => s.marks);
    if (marksBarChart) marksBarChart.destroy();
    marksBarChart = new Chart(ctx1, { type:'bar', data:{ labels, datasets:[{ label:'Marks', data }] }, options:{ responsive:true, plugins:{legend:{display:false}} }});
  }

  // Attendance Pie (bands)
  const ctx2 = document.getElementById("attendancePieChart");
  if (ctx2){
    const high = students.filter(s => s.attendance >= 75).length;
    const mid  = students.filter(s => s.attendance >= 50 && s.attendance < 75).length;
    const low  = students.filter(s => s.attendance < 50).length;
    if (attendancePieChart) attendancePieChart.destroy();
    attendancePieChart = new Chart(ctx2, { type:'pie', data:{ labels:['High (≥75%)','Medium (50–74%)','Low (<50%)'], datasets:[{ data:[high, mid, low] }] }, options:{ responsive:true }});
  }

  // Risk Distribution
  const ctx3 = document.getElementById("riskChart");
  if (ctx3){
    const lows = students.filter(s => successIndex(s) >= 70).length;
    const meds = students.filter(s => successIndex(s) >= 40 && successIndex(s) < 70).length;
    const highs= students.filter(s => successIndex(s) < 40).length;
    if (riskChart) riskChart.destroy();
    riskChart = new Chart(ctx3, { type:'doughnut', data:{ labels:['Low','Medium','High'], datasets:[{ data:[lows, meds, highs] }] }, options:{ responsive:true }});
  }

  const perfIndex = Math.round((avgMarks + avgAttendance)/2);
  const idxText = document.getElementById("classIndexText");
  if (idxText) idxText.innerText = `Avg Marks: ${avgMarks} | Avg Attendance: ${avgAttendance} | Performance Index: ${perfIndex}`;
  const prog = document.getElementById("classProgress");
  if (prog) prog.style.width = Math.min(100, Math.max(0, perfIndex)) + "%";

  const totalEl = document.getElementById("totalStudents");
  if (totalEl) totalEl.innerText = students.length;
}

// ========== Chatbot (Role-aware) ==========
function toggleChat(){
  const c = document.getElementById("chatbot");
  c.style.display = (c.style.display === "flex") ? "none" : "flex";
  if (c.style.display === "flex") { const b = document.getElementById("chatBody"); if (b && b.childElementCount===0) botIntro(); }
}
window.toggleChat = toggleChat;

function chatbotBoot(role, username){
  const body = document.getElementById("chatBody");
  if (!body) return;
  body.innerHTML = "";
  body.dataset.role = role;
  body.dataset.username = username;
  botIntro();
}

function botIntro(){
  const body = document.getElementById("chatBody");
  const role = body?.dataset.role || "student";
  pushBot(`Hi ${role === 'teacher' ? 'Teacher' : 'Student'}! Ask me things like:
- "${role==='teacher'?'high risk list':'my risk'}"
- "attendance average"
- "${role==='teacher'?'how to add student':'how to improve'}"
- "my marks" / "my attendance"${role==='teacher'?' / "class average"':''}`);
}

function pushUser(text){
  const body = document.getElementById("chatBody");
  const p = document.createElement("p"); p.innerHTML = `<b>You:</b> ${text}`; body.appendChild(p); body.scrollTop = body.scrollHeight;
}
function pushBot(text){
  const body = document.getElementById("chatBody");
  const p = document.createElement("p"); p.innerHTML = `<b>Bot:</b> ${text}`; body.appendChild(p); body.scrollTop = body.scrollHeight;
}

function sendMessage(){
  const input = document.getElementById("chatInput");
  const msg = (input.value||"").trim();
  if (!msg) return;
  pushUser(msg);
  input.value = "";
  handleBot(msg);
}
window.sendMessage = sendMessage;

function handleBot(msg){
  const body = document.getElementById("chatBody");
  const role = body?.dataset.role || "student";
  const username = body?.dataset.username || "";
  const students = loadJSON(STUDENTS_KEY, []);

  const m = msg.toLowerCase();

  // Common quick replies
  if (m.includes("hello") || m.includes("hi")) return pushBot("Hello! How can I help?");
  if (m.includes("help")) return pushBot(role==="teacher" ? 'Try "high risk list", "class average", "how to add student".' : 'Try "my risk", "my marks", "how to improve".');

  if (role === "student"){
    const me = students.find(s => s.name === username);
    if (m.includes("my marks")) return pushBot(me ? `Your marks: ${me.marks}` : "I don't see your data yet. Ask teacher to add.");
    if (m.includes("my attendance")) return pushBot(me ? `Your attendance: ${me.attendance}%` : "No attendance found yet.");
    if (m.includes("my risk") || m.includes("am i at risk") || m.includes("risk")){
      if (!me) return pushBot("No data found. Once teacher adds your data, I can compute risk.");
      const idx = successIndex(me), risk = 100 - idx, level = riskBandFromIdx(idx);
      return pushBot(`Risk: ${risk}% (${level}). Success Index: ${idx}. Focus on improving ${me.marks < 70 ? 'marks' : 'attendance'} first.`);
    }
    if (m.includes("improve")){
      return pushBot("Plan: 1) Make a weekly study schedule, 2) Practice past papers, 3) Keep attendance ≥ 75%, 4) Track progress weekly.");
    }
  } else {
    // teacher role
    if (m.includes("how to add")) return pushBot('Go to "Add / Manage Students", fill fields, and press "Save / Add". Use the same name as student username to link.');
    if (m.includes("class average")){
      const avgM = students.length ? Math.round(students.reduce((s,x)=>s+x.marks,0)/students.length) : 0;
      const avgA = students.length ? Math.round(students.reduce((s,x)=>s+x.attendance,0)/students.length) : 0;
      return pushBot(`Class Avg — Marks: ${avgM}, Attendance: ${avgA}%.`);
    }
    if (m.includes("high risk")){
      const high = students.filter(s => successIndex(s) < 40).map(s => s.name);
      return pushBot(high.length ? `High-risk students: ${high.join(", ")}` : "No students in high-risk band 🎉");
    }
    if (m.includes("attendance")){
      const bands = { high:0, mid:0, low:0 };
      students.forEach(s => { if (s.attendance>=75) bands.high++; else if (s.attendance>=50) bands.mid++; else bands.low++; });
      return pushBot(`Attendance bands — High(≥75): ${bands.high}, Medium(50–74): ${bands.mid}, Low(<50): ${bands.low}.`);
    }
  }

  // fallback
  pushBot("I didn't get that. Try 'help' for examples.");
}

// ========== Page Routing Boot ==========
window.addEventListener("load", () => {
  if (document.querySelector("#studentTable")) initIfTeacherPage();
  if (document.querySelector("#stu-username")) initIfStudentPage();
});
