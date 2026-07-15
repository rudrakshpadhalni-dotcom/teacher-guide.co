"use client";
import "../lib/storagePolyfill";
import React, { useState, useEffect, useRef, useCallback, useMemo } from "react";
import * as THREE from "three";
import {
  BarChart, Bar, PieChart, Pie, Cell, XAxis, YAxis,
  CartesianGrid, Tooltip, ResponsiveContainer, Legend,
} from "recharts";
import {
  Home, Users, FileText, Box, Target, BarChart3, Search, Bell, ChevronRight,
  Loader2, Sparkles, Plus, Copy, RotateCcw, Play, AlertCircle, TrendingUp,
  Clock, BookOpen, FlaskConical, Dna, Globe2, Atom, GraduationCap,
  ArrowRight, ArrowLeft, UserPlus, Info, Trash2, CheckCircle2,
  MessageSquare, Send, Camera, X,
} from "lucide-react";

/* ======================================================================
   Design tokens
   ====================================================================== */
const C = {
  navy: "#1D3557", navyDark: "#152B44",
  teal: "#2A9D8F", tealDark: "#1F7A70", tealLight: "#8FD9CF", tealPale: "#F1FAF8",
  coral: "#E76F51", coralLight: "#FCE9E3",
  bg: "#F3F6F9", card: "#FFFFFF", border: "#E4E9EF",
  text: "#1E2A32", textMuted: "#647285", textFaint: "#96A3B0",
  purple: "#6C6FAE", amber: "#C98A2E",
};
const FONT = "'Segoe UI', ui-sans-serif, system-ui, -apple-system, Helvetica, Arial, sans-serif";
const TEACHER_NAME = "Riya Patel";

/* ======================================================================
   Storage helpers (per-browser persistence)
   A timeout guarantees these never hang the UI even if storage stalls.
   ====================================================================== */
function withTimeout(promise, ms) {
  let timer;
  const timeout = new Promise((resolve) => { timer = setTimeout(() => resolve(undefined), ms); });
  return Promise.race([Promise.resolve(promise), timeout]).then(
    (v) => { clearTimeout(timer); return v; },
    (e) => { clearTimeout(timer); throw e; }
  );
}
async function loadJSON(key, fallback) {
  try {
    const r = await withTimeout(window.storage.get(key, false), 2500);
    if (!r || r.value == null) return fallback;
    return JSON.parse(r.value);
  } catch (e) {
    return fallback;
  }
}
async function saveJSON(key, value) {
  try {
    await withTimeout(window.storage.set(key, JSON.stringify(value), false), 2500);
  } catch (e) {
    /* non-fatal in a prototype */
  }
}
async function deleteKey(key) {
  try {
    await withTimeout(window.storage.delete(key, false), 2500);
  } catch (e) {
    /* non-fatal — key may not exist */
  }
}

/* ======================================================================
   Claude API helpers
   ====================================================================== */
async function callClaudeMessages(messages, systemPrompt) {
  const response = await fetch("/api/claude", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ system: systemPrompt, messages }),
  });
  if (!response.ok) {
    let detail = "";
    try { detail = (await response.json()).error || ""; } catch (e) { /* ignore */ }
    throw new Error(detail || "The AI request failed (status " + response.status + "). Please try again.");
  }
  const data = await response.json();
  const text = (data.content || [])
    .map((block) => (block.type === "text" ? block.text : ""))
    .filter(Boolean)
    .join("\n")
    .trim();
  if (!text) throw new Error("The AI returned an empty response. Please try again.");
  return text;
}
async function callClaude(userPrompt, systemPrompt) {
  return callClaudeMessages([{ role: "user", content: userPrompt }], systemPrompt);
}
async function callClaudeVision(base64Data, mediaType, textPrompt, systemPrompt) {
  return callClaudeMessages(
    [{
      role: "user",
      content: [
        { type: "image", source: { type: "base64", media_type: mediaType, data: base64Data } },
        { type: "text", text: textPrompt },
      ],
    }],
    systemPrompt
  );
}

/* ======================================================================
   Image helpers (read → downscale via canvas → base64 data URL)
   ====================================================================== */
function readFileAsDataURL(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Could not read that file."));
    reader.onload = () => resolve(reader.result);
    reader.readAsDataURL(file);
  });
}
function loadImageEl(src) {
  return new Promise((resolve, reject) => {
    const img = new window.Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Could not load that image."));
    img.src = src;
  });
}
function canvasResize(img, maxDim, quality) {
  let width = img.width, height = img.height;
  if (width > maxDim || height > maxDim) {
    if (width > height) { height = Math.round(height * (maxDim / width)); width = maxDim; }
    else { width = Math.round(width * (maxDim / height)); height = maxDim; }
  }
  const canvas = document.createElement("canvas");
  canvas.width = width; canvas.height = height;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(img, 0, 0, width, height);
  return canvas.toDataURL("image/jpeg", quality || 0.85);
}
async function resizeFileToDataURL(file, maxDim, quality) {
  const raw = await readFileAsDataURL(file);
  const img = await loadImageEl(raw);
  return canvasResize(img, maxDim, quality);
}

function parseSections(text, labels) {
  const escaped = labels.map((l) => l.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const re = new RegExp("\\*{0,2}(" + escaped.join("|") + ")\\*{0,2}", "gi");
  const matches = [];
  let m;
  while ((m = re.exec(text)) !== null) {
    matches.push({ label: m[1], index: m.index, end: m.index + m[0].length });
  }
  const out = {};
  matches.forEach((mm, i) => {
    const found = labels.find((l) => l.toLowerCase() === mm.label.toLowerCase());
    if (!found) return;
    const key = found.slice(0, -1);
    const start = mm.end;
    const end = i + 1 < matches.length ? matches[i + 1].index : text.length;
    out[key] = text.slice(start, end).trim();
  });
  return out;
}

function timeAgo(dateStr) {
  const diff = Date.now() - new Date(dateStr).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return mins + "m ago";
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return hrs + "h ago";
  const days = Math.floor(hrs / 24);
  return days + "d ago";
}

function useLiveRef(value) {
  const ref = useRef(value);
  ref.current = value;
  return ref;
}

/* ======================================================================
   Mock / seed data
   ====================================================================== */
const FIRST_NAMES = ["Amara", "Diego", "Priya", "Ethan", "Fatima", "Liam", "Sofia", "Noah", "Zara", "Mateo", "Grace", "Ivan", "Maya", "Lucas", "Aisha", "Owen", "Nadia", "Theo"];
const LAST_NAMES = ["Chen", "Ruiz", "Nair", "Brooks", "Ali", "O'Connor", "Rossi", "Kim", "Ahmed", "Silva", "Osei", "Petrov", "Iyer", "Meyer", "Bello", "Clarke", "Farouk", "Singh"];

function seedClasses() {
  return [
    { id: "c1", name: "Physical Science", period: "Period 3", subject: "Physics", grade: "8", topics: ["Forces & Motion", "Energy Transfer", "Waves & Sound", "Simple Machines"] },
    { id: "c2", name: "Mathematics", period: "Period 1", subject: "Math", grade: "6", topics: ["Fractions", "Ratios & Proportions", "Linear Equations", "Geometry Basics"] },
    { id: "c3", name: "Biology", period: "Period 5", subject: "Biology", grade: "10", topics: ["Cell Structure", "Genetics", "Ecosystems", "Human Body Systems"] },
  ];
}
function seededScore(seedStr, i) {
  let h = 0;
  for (let k = 0; k < seedStr.length; k++) h = (h * 31 + seedStr.charCodeAt(k)) % 977;
  return Math.max(38, Math.min(99, 52 + ((h + i * 17) % 46)));
}
function seedStudents(classes) {
  const students = [];
  let idx = 0;
  classes.forEach((cls) => {
    for (let i = 0; i < 6; i++) {
      const first = FIRST_NAMES[idx % FIRST_NAMES.length];
      const last = LAST_NAMES[(idx * 3) % LAST_NAMES.length];
      idx++;
      const name = first + " " + last;
      const history = cls.topics.map((topic, ti) => ({
        topic, score: seededScore(name + cls.id, ti), maxScore: 100,
        date: "2026-0" + ((ti % 6) + 1) + "-1" + (ti + 2),
      }));
      students.push({ id: cls.id + "-s" + i, classId: cls.id, name, history });
    }
  });
  return students;
}

/* ======================================================================
   Global styles
   ====================================================================== */
function GlobalStyle() {
  return (
    <style>{`
      @keyframes tg-spin { to { transform: rotate(360deg); } }
      @keyframes tg-fade { from { opacity:0; transform:translateY(4px);} to {opacity:1; transform:translateY(0);} }
      .tg-spin { animation: tg-spin 0.9s linear infinite; display:inline-flex; }
      .tg-fade { animation: tg-fade 0.25s ease; }
      .tg-scroll::-webkit-scrollbar { width:8px; height:8px; }
      .tg-scroll::-webkit-scrollbar-thumb { background:#C7D2DB; border-radius:8px; }
      .tg-scroll::-webkit-scrollbar-track { background:transparent; }
      .tg-nav-btn { transition: background .15s ease; cursor:pointer; }
      .tg-nav-btn:hover { background: rgba(255,255,255,0.08); }
      .tg-btn { transition: filter .15s ease, transform .1s ease; cursor:pointer; }
      .tg-btn:hover { filter: brightness(1.06); }
      .tg-btn:active { transform: scale(0.98); }
      .tg-card-hover { transition: box-shadow .18s ease, transform .18s ease, border-color .18s ease; }
      .tg-card-hover:hover { box-shadow: 0 10px 24px rgba(29,53,87,0.12); transform: translateY(-2px); border-color:#C7D2DB; }
      .tg-input:focus, .tg-select:focus { outline:none; border-color:#2A9D8F !important; box-shadow:0 0 0 3px rgba(42,157,143,0.15); }
      input[type=range].tg-range { -webkit-appearance:none; appearance:none; height:6px; border-radius:4px; background:#E4E9EF; }
      input[type=range].tg-range::-webkit-slider-thumb { -webkit-appearance:none; width:18px; height:18px; border-radius:50%; background:#2A9D8F; border:3px solid #fff; box-shadow:0 1px 4px rgba(0,0,0,0.3); cursor:pointer; margin-top:-6px; }
      input[type=range].tg-range::-moz-range-thumb { width:18px; height:18px; border-radius:50%; background:#2A9D8F; border:3px solid #fff; cursor:pointer; }
      .tg-chip { transition: all .15s ease; cursor:pointer; }
      .tg-legend-btn:hover { background:#F1FAF8 !important; }
      .tg-3d-stage { cursor: grab; }
      .tg-3d-stage:active { cursor: grabbing; }
    `}</style>
  );
}

/* ======================================================================
   Small UI primitives
   ====================================================================== */
function Card({ children, style, hover, onClick, className }) {
  return (
    <div
      onClick={onClick}
      className={(hover ? "tg-card-hover " : "") + (className || "")}
      style={{ background: C.card, border: "1px solid " + C.border, borderRadius: 14, boxShadow: "0 1px 2px rgba(20,30,45,0.04)", ...style }}
    >
      {children}
    </div>
  );
}

function Spinner({ size = 16, color = "#fff" }) {
  return <Loader2 size={size} color={color} className="tg-spin" />;
}

function Button({ children, onClick, variant = "primary", icon: Icon, disabled, style, type = "button" }) {
  const base = { display: "inline-flex", alignItems: "center", gap: 8, justifyContent: "center", padding: "10px 18px", borderRadius: 10, fontSize: 14, fontWeight: 600, border: "1px solid transparent", fontFamily: FONT, whiteSpace: "nowrap" };
  const variants = {
    primary: { background: disabled ? "#9FC7C1" : C.teal, color: "#fff" },
    navy: { background: disabled ? "#7C93A8" : C.navy, color: "#fff" },
    ghost: { background: "transparent", color: C.navy, border: "1px solid " + C.border },
    coral: { background: disabled ? "#F0B7A5" : C.coral, color: "#fff" },
  };
  return (
    <button type={type} className="tg-btn" onClick={onClick} disabled={disabled} style={{ ...base, ...variants[variant], cursor: disabled ? "not-allowed" : "pointer", ...style }}>
      {Icon ? <Icon size={16} /> : null}
      {children}
    </button>
  );
}

function Field({ label, children }) {
  return (
    <div style={{ marginBottom: 16 }}>
      <label style={{ display: "block", fontSize: 12.5, fontWeight: 700, color: C.textMuted, marginBottom: 6, letterSpacing: 0.2 }}>{label}</label>
      {children}
    </div>
  );
}

const inputStyle = { width: "100%", padding: "10px 12px", borderRadius: 9, border: "1px solid " + C.border, fontSize: 14, fontFamily: FONT, color: C.text, background: "#fff", boxSizing: "border-box" };

function TextInput(props) {
  return <input className="tg-input" style={inputStyle} {...props} />;
}
function Select({ value, onChange, options }) {
  return (
    <select className="tg-select" value={value} onChange={onChange} style={{ ...inputStyle, cursor: "pointer" }}>
      {options.map((o) => {
        const val = o && o.value !== undefined ? o.value : o;
        const label = o && o.label !== undefined ? o.label : o;
        return <option key={val} value={val}>{label}</option>;
      })}
    </select>
  );
}

function Badge({ children, color = C.teal, bg = C.tealPale }) {
  return <span style={{ display: "inline-flex", alignItems: "center", gap: 5, padding: "3px 10px", borderRadius: 999, fontSize: 11.5, fontWeight: 700, color, background: bg }}>{children}</span>;
}

function Chip({ active, onClick, children }) {
  return (
    <button className="tg-chip" onClick={onClick} style={{ padding: "8px 14px", borderRadius: 999, fontSize: 13, fontWeight: 600, fontFamily: FONT, border: "1px solid " + (active ? C.teal : C.border), background: active ? C.teal : "#fff", color: active ? "#fff" : C.textMuted }}>
      {children}
    </button>
  );
}

function SectionHeader({ eyebrow, title, description, right }) {
  return (
    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", marginBottom: 22, flexWrap: "wrap", gap: 12 }}>
      <div>
        {eyebrow ? <div style={{ fontSize: 12, fontWeight: 700, color: C.coral, letterSpacing: 1.2, marginBottom: 4 }}>{eyebrow.toUpperCase()}</div> : null}
        <h1 style={{ fontSize: 24, fontWeight: 800, color: C.navy, margin: 0 }}>{title}</h1>
        {description ? <p style={{ fontSize: 14, color: C.textMuted, margin: "6px 0 0", maxWidth: 640 }}>{description}</p> : null}
      </div>
      {right}
    </div>
  );
}

function EmptyState({ icon: Icon, title, description, action }) {
  return (
    <div style={{ textAlign: "center", padding: "40px 24px", color: C.textMuted }}>
      <div style={{ width: 52, height: 52, borderRadius: 16, background: C.tealPale, display: "flex", alignItems: "center", justifyContent: "center", margin: "0 auto 14px" }}>
        <Icon size={24} color={C.teal} />
      </div>
      <div style={{ fontWeight: 700, color: C.navy, fontSize: 14.5, marginBottom: 4 }}>{title}</div>
      <div style={{ fontSize: 13, maxWidth: 340, margin: "0 auto 14px" }}>{description}</div>
      {action}
    </div>
  );
}

function StatCard({ icon: Icon, label, value, color }) {
  return (
    <Card style={{ padding: 18, display: "flex", alignItems: "center", gap: 14 }}>
      <div style={{ width: 44, height: 44, borderRadius: 12, background: color, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
        <Icon size={20} color="#fff" />
      </div>
      <div>
        <div style={{ fontSize: 22, fontWeight: 800, color: C.navy, lineHeight: 1 }}>{value}</div>
        <div style={{ fontSize: 12.5, color: C.textMuted, marginTop: 3, fontWeight: 600 }}>{label}</div>
      </div>
    </Card>
  );
}

function SliderRow({ label, value, min, max, step, unit, onChange }) {
  return (
    <div style={{ marginBottom: 18 }}>
      <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12.5, fontWeight: 700, color: C.textMuted, marginBottom: 8 }}>
        <span>{label}</span><span style={{ color: C.navy }}>{value}{unit}</span>
      </div>
      <input type="range" className="tg-range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} style={{ width: "100%" }} />
    </div>
  );
}

const docLabelStyle = { fontSize: 11, fontWeight: 800, color: C.tealDark, textTransform: "uppercase", letterSpacing: 0.6, marginBottom: 6 };
const docTextStyle = { fontSize: 14, color: C.text, lineHeight: 1.65, whiteSpace: "pre-wrap" };
const thStyle = { padding: "10px 16px", fontSize: 11, fontWeight: 700, color: C.textMuted, textTransform: "uppercase", letterSpacing: 0.4 };
const tdStyle = { padding: "11px 16px", color: C.text };

function scoreBadgeProps(avg) {
  if (avg >= 75) return { color: C.tealDark, bg: C.tealPale };
  if (avg >= 60) return { color: "#B8860B", bg: "#FFF6E0" };
  return { color: C.coral, bg: C.coralLight };
}

/* ======================================================================
   Reusable Three.js stage (drag to orbit, wheel to zoom — no OrbitControls)
   ====================================================================== */
function ThreeStage({ setup, onFrame, height = 360, bg = "#0B1B2B" }) {
  const mountRef = useRef(null);

  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return undefined;
    const width = mount.clientWidth || 400;

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 1000);
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setSize(width, height);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    mount.appendChild(renderer.domElement);

    let radius = 9, theta = 0.7, phi = 1.15;
    const target = new THREE.Vector3(0, 1, 0);
    function updateCam() {
      camera.position.set(
        target.x + radius * Math.sin(phi) * Math.sin(theta),
        target.y + radius * Math.cos(phi),
        target.z + radius * Math.sin(phi) * Math.cos(theta)
      );
      camera.lookAt(target);
    }
    updateCam();

    let dragging = false, lastX = 0, lastY = 0;
    const getXY = (e) => (e.touches ? [e.touches[0].clientX, e.touches[0].clientY] : [e.clientX, e.clientY]);
    function onDown(e) { dragging = true; const xy = getXY(e); lastX = xy[0]; lastY = xy[1]; }
    function onMoveHandler(e) {
      if (!dragging) return;
      const xy = getXY(e);
      const dx = xy[0] - lastX, dy = xy[1] - lastY;
      lastX = xy[0]; lastY = xy[1];
      theta -= dx * 0.008;
      phi = Math.min(Math.max(phi - dy * 0.008, 0.35), Math.PI - 0.35);
      updateCam();
    }
    function onUp() { dragging = false; }
    function onWheel(e) {
      e.preventDefault();
      radius = Math.min(Math.max(radius + e.deltaY * 0.012, 3.5), 18);
      updateCam();
    }
    const dom = renderer.domElement;
    dom.style.touchAction = "none";
    dom.addEventListener("mousedown", onDown);
    window.addEventListener("mousemove", onMoveHandler);
    window.addEventListener("mouseup", onUp);
    dom.addEventListener("touchstart", onDown, { passive: true });
    window.addEventListener("touchmove", onMoveHandler, { passive: true });
    window.addEventListener("touchend", onUp);
    dom.addEventListener("wheel", onWheel, { passive: false });

    const ctx = setup ? setup({ scene, camera, renderer }) || {} : {};

    let raf;
    function loop(tMs) {
      const t = tMs / 1000;
      if (onFrame) onFrame({ t, scene, camera, renderer, ...ctx });
      renderer.render(scene, camera);
      raf = requestAnimationFrame(loop);
    }
    raf = requestAnimationFrame(loop);

    function onResize() {
      const w = mount.clientWidth || width;
      camera.aspect = w / height;
      camera.updateProjectionMatrix();
      renderer.setSize(w, height);
    }
    window.addEventListener("resize", onResize);

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", onResize);
      dom.removeEventListener("mousedown", onDown);
      window.removeEventListener("mousemove", onMoveHandler);
      window.removeEventListener("mouseup", onUp);
      dom.removeEventListener("wheel", onWheel);
      window.removeEventListener("touchend", onUp);
      try { mount.removeChild(dom); } catch (e) { /* already removed */ }
      renderer.dispose();
    };
  }, []);

  return <div ref={mountRef} className="tg-3d-stage" style={{ width: "100%", height, borderRadius: 14, overflow: "hidden", background: bg }} />;
}

function makeBondMesh(a, b, color) {
  const dir = new THREE.Vector3().subVectors(b, a);
  const length = dir.length() || 0.01;
  const geo = new THREE.CylinderGeometry(0.055, 0.055, length, 10);
  const mat = new THREE.MeshStandardMaterial({ color: color || 0xb8c4cc });
  const mesh = new THREE.Mesh(geo, mat);
  const mid = new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5);
  mesh.position.copy(mid);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize());
  return mesh;
}

/* ======================================================================
   Simulation: Physics — Projectile Motion
   ====================================================================== */
const GRAVITY = { earth: { g: 9.8, label: "Earth" }, moon: { g: 1.62, label: "Moon" }, mars: { g: 3.71, label: "Mars" } };

function PhysicsSim() {
  const [angle, setAngle] = useState(45);
  const [velocity, setVelocity] = useState(18);
  const [gravityKey, setGravityKey] = useState("earth");
  const [playToken, setPlayToken] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);

  const g = GRAVITY[gravityKey].g;
  const rad = (angle * Math.PI) / 180;
  const T = Math.max((2 * velocity * Math.sin(rad)) / g, 0.05);
  const range = (velocity * velocity * Math.sin(2 * rad)) / g;
  const maxHeight = (velocity * velocity * Math.sin(rad) * Math.sin(rad)) / (2 * g);

  const paramsRef = useLiveRef({ angle, velocity, g, T, range, playToken, isPlaying });
  const animRef = useRef({ token: -1, startT: 0 });

  const setup = useCallback(({ scene }) => {
    scene.add(new THREE.GridHelper(14, 14, 0x2c4a68, 0x1c3348));
    const ground = new THREE.Mesh(new THREE.CircleGeometry(7.2, 48), new THREE.MeshStandardMaterial({ color: 0x0f2338, roughness: 1 }));
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.01;
    scene.add(ground);

    const launcher = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.55, 16), new THREE.MeshStandardMaterial({ color: 0xe76f51 }));
    launcher.position.set(-5, 0.28, 0);
    launcher.rotation.z = Math.PI / 2;
    scene.add(launcher);

    const flag = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.4, 4), new THREE.MeshStandardMaterial({ color: 0x7fd9cc }));
    flag.position.set(5, 0.2, 0);
    scene.add(flag);

    const ball = new THREE.Mesh(new THREE.SphereGeometry(0.17, 20, 20), new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0x2a9d8f, emissiveIntensity: 0.35 }));
    ball.position.set(-5, 0.45, 0);
    scene.add(ball);

    const lineGeo = new THREE.BufferGeometry();
    const lineMat = new THREE.LineDashedMaterial({ color: 0x7fd9cc, dashSize: 0.14, gapSize: 0.09, transparent: true, opacity: 0.85 });
    const line = new THREE.Line(lineGeo, lineMat);
    scene.add(line);

    scene.add(new THREE.HemisphereLight(0xbfe3dc, 0x0a1420, 1.15));
    const dir = new THREE.DirectionalLight(0xffffff, 0.55);
    dir.position.set(4, 6, 3);
    scene.add(dir);

    return { ball, line };
  }, []);

  const onFrame = useCallback(({ ball, line, t }) => {
    const p = paramsRef.current;
    const rad2 = (p.angle * Math.PI) / 180;
    const R = Math.max(p.range, 0.6);
    const scale = 9.4 / R;
    const N = 50;
    const pts = [];
    for (let i = 0; i <= N; i++) {
      const tt = (i / N) * p.T;
      const x = p.velocity * Math.cos(rad2) * tt;
      const y = Math.max(p.velocity * Math.sin(rad2) * tt - 0.5 * p.g * tt * tt, 0);
      pts.push(new THREE.Vector3(x * scale - 5, y * scale, 0));
    }
    line.geometry.setFromPoints(pts);
    line.computeLineDistances();

    const anim = animRef.current;
    if (anim.token !== p.playToken) { anim.token = p.playToken; anim.startT = t; }

    if (p.isPlaying) {
      const dur = 2.3;
      let frac = (t - anim.startT) / dur;
      if (frac > 1) frac = 1;
      const tt = frac * p.T;
      const x = p.velocity * Math.cos(rad2) * tt;
      const y = Math.max(p.velocity * Math.sin(rad2) * tt - 0.5 * p.g * tt * tt, 0);
      ball.position.set(x * scale - 5, y * scale + 0.17, 0);
    } else {
      ball.position.set(-5, 0.45, 0);
    }
  }, []);

  return (
    <div style={{ display: "grid", gridTemplateColumns: "1.5fr 1fr", gap: 20 }}>
      <div>
        <ThreeStage setup={setup} onFrame={onFrame} height={340} />
        <div style={{ display: "flex", gap: 10, marginTop: 14 }}>
          <StatPill label="Max height" value={maxHeight.toFixed(1) + " m"} />
          <StatPill label="Range" value={range.toFixed(1) + " m"} />
          <StatPill label="Time of flight" value={T.toFixed(2) + " s"} />
        </div>
      </div>
      <div>
        <SliderRow label="Launch angle" value={angle} min={10} max={80} step={1} unit="°" onChange={setAngle} />
        <SliderRow label="Initial velocity" value={velocity} min={5} max={30} step={1} unit=" m/s" onChange={setVelocity} />
        <Field label="Gravity">
          <div style={{ display: "flex", gap: 8 }}>
            {Object.keys(GRAVITY).map((k) => <Chip key={k} active={gravityKey === k} onClick={() => setGravityKey(k)}>{GRAVITY[k].label}</Chip>)}
          </div>
        </Field>
        <Button icon={Play} onClick={() => { setIsPlaying(true); setPlayToken((v) => v + 1); }} style={{ width: "100%", marginTop: 8 }}>Launch</Button>
        <p style={{ fontSize: 12.5, color: C.textMuted, marginTop: 14, lineHeight: 1.5 }}>
          Drag to orbit, scroll to zoom. Adjust angle, velocity, and gravity to see how each one reshapes the trajectory.
        </p>
      </div>
    </div>
  );
}

function StatPill({ label, value }) {
  return (
    <div style={{ flex: 1, background: C.tealPale, borderRadius: 10, padding: "10px 14px" }}>
      <div style={{ fontSize: 10.5, fontWeight: 700, color: C.tealDark, textTransform: "uppercase", letterSpacing: 0.4 }}>{label}</div>
      <div style={{ fontSize: 17, fontWeight: 800, color: C.navy, marginTop: 2 }}>{value}</div>
    </div>
  );
}

/* ======================================================================
   Simulation: Chemistry — Molecule Viewer
   ====================================================================== */
const MOLECULES = {
  water: { name: "Water", formula: "H₂O", fact: "The bent 104.5° shape makes water polar — the reason it dissolves so many substances.",
    atoms: [{ el: "O", pos: [0, 0, 0], color: 0xe74c3c, r: 0.34 }, { el: "H", pos: [0.76, 0.58, 0], color: 0xffffff, r: 0.2 }, { el: "H", pos: [-0.76, 0.58, 0], color: 0xffffff, r: 0.2 }],
    bonds: [[0, 1], [0, 2]] },
  methane: { name: "Methane", formula: "CH₄", fact: "Four hydrogens arranged in a tetrahedron — the simplest hydrocarbon, and a potent greenhouse gas.",
    atoms: [{ el: "C", pos: [0, 0, 0], color: 0x3d4a56, r: 0.32 }, { el: "H", pos: [0.63, 0.63, 0.63], color: 0xffffff, r: 0.18 }, { el: "H", pos: [-0.63, -0.63, 0.63], color: 0xffffff, r: 0.18 }, { el: "H", pos: [-0.63, 0.63, -0.63], color: 0xffffff, r: 0.18 }, { el: "H", pos: [0.63, -0.63, -0.63], color: 0xffffff, r: 0.18 }],
    bonds: [[0, 1], [0, 2], [0, 3], [0, 4]] },
  co2: { name: "Carbon Dioxide", formula: "CO₂", fact: "A linear 180° molecule — its shape is why CO₂ is non-polar despite having polar bonds.",
    atoms: [{ el: "C", pos: [0, 0, 0], color: 0x3d4a56, r: 0.3 }, { el: "O", pos: [0.95, 0, 0], color: 0xe74c3c, r: 0.3 }, { el: "O", pos: [-0.95, 0, 0], color: 0xe74c3c, r: 0.3 }],
    bonds: [[0, 1], [0, 2]] },
  ammonia: { name: "Ammonia", formula: "NH₃", fact: "A trigonal-pyramidal shape with a lone pair — the reason ammonia acts as a weak base.",
    atoms: [{ el: "N", pos: [0, 0.18, 0], color: 0x3498db, r: 0.3 }, { el: "H", pos: [0.7, -0.32, 0.4], color: 0xffffff, r: 0.18 }, { el: "H", pos: [-0.7, -0.32, 0.4], color: 0xffffff, r: 0.18 }, { el: "H", pos: [0, -0.32, -0.75], color: 0xffffff, r: 0.18 }],
    bonds: [[0, 1], [0, 2], [0, 3]] },
};
const ELEMENT_COLOR = { O: "#E74C3C", H: "#B8C4CC", C: "#3D4A56", N: "#3498DB" };

function ChemistrySim() {
  const [moleculeKey, setMoleculeKey] = useState("water");
  const [highlight, setHighlight] = useState(null);
  const paramsRef = useLiveRef({ moleculeKey, highlight });
  const stateRef = useRef({ group: null, atomMeshes: [], built: null });

  const setup = useCallback(({ scene }) => {
    const group = new THREE.Group();
    scene.add(group);
    scene.add(new THREE.HemisphereLight(0xffffff, 0x0a1420, 1.25));
    const dir = new THREE.DirectionalLight(0xffffff, 0.7);
    dir.position.set(3, 5, 4);
    scene.add(dir);
    stateRef.current.group = group;
    return {};
  }, []);

  function build(key) {
    const group = stateRef.current.group;
    if (!group) return;
    while (group.children.length) group.remove(group.children[0]);
    const mol = MOLECULES[key];
    const atomMeshes = [];
    mol.atoms.forEach((a) => {
      const mesh = new THREE.Mesh(new THREE.SphereGeometry(a.r, 24, 24), new THREE.MeshStandardMaterial({ color: a.color, roughness: 0.4 }));
      mesh.position.set(a.pos[0], a.pos[1], a.pos[2]);
      mesh.userData.el = a.el;
      group.add(mesh);
      atomMeshes.push(mesh);
    });
    mol.bonds.forEach((pair) => {
      const a = new THREE.Vector3(mol.atoms[pair[0]].pos[0], mol.atoms[pair[0]].pos[1], mol.atoms[pair[0]].pos[2]);
      const b = new THREE.Vector3(mol.atoms[pair[1]].pos[0], mol.atoms[pair[1]].pos[1], mol.atoms[pair[1]].pos[2]);
      group.add(makeBondMesh(a, b));
    });
    stateRef.current.atomMeshes = atomMeshes;
    stateRef.current.built = key;
  }

  const onFrame = useCallback(({ t }) => {
    const p = paramsRef.current;
    if (stateRef.current.built !== p.moleculeKey) build(p.moleculeKey);
    const group = stateRef.current.group;
    if (group) group.rotation.y = t * 0.3;
    stateRef.current.atomMeshes.forEach((m) => {
      const isHi = p.highlight && m.userData.el === p.highlight;
      const s = isHi ? 1.3 + Math.sin(t * 5) * 0.06 : 1;
      m.scale.setScalar(s);
    });
  }, []);

  const mol = MOLECULES[moleculeKey];
  const elements = Array.from(new Set(mol.atoms.map((a) => a.el)));

  return (
    <div style={{ display: "grid", gridTemplateColumns: "1.5fr 1fr", gap: 20 }}>
      <div>
        <ThreeStage setup={setup} onFrame={onFrame} height={340} />
        <div style={{ marginTop: 14, display: "flex", gap: 8, flexWrap: "wrap" }}>
          {elements.map((el) => (
            <button key={el} className="tg-legend-btn tg-chip" onClick={() => setHighlight(highlight === el ? null : el)}
              style={{ display: "flex", alignItems: "center", gap: 7, padding: "7px 12px", borderRadius: 999, border: "1px solid " + C.border, background: highlight === el ? C.tealPale : "#fff", fontFamily: FONT, fontSize: 12.5, fontWeight: 600, color: C.text }}>
              <span style={{ width: 11, height: 11, borderRadius: "50%", background: ELEMENT_COLOR[el], border: "1px solid rgba(0,0,0,0.15)" }} />
              {el}
            </button>
          ))}
        </div>
      </div>
      <div>
        <Field label="Molecule">
          <Select value={moleculeKey} onChange={(e) => setMoleculeKey(e.target.value)} options={Object.keys(MOLECULES).map((k) => ({ value: k, label: MOLECULES[k].name + " (" + MOLECULES[k].formula + ")" }))} />
        </Field>
        <Card style={{ padding: 16, background: C.tealPale, border: "none" }}>
          <div style={{ fontSize: 26, fontWeight: 800, color: C.navy, marginBottom: 4 }}>{mol.formula}</div>
          <div style={{ fontSize: 13, color: C.tealDark, lineHeight: 1.5 }}>{mol.fact}</div>
        </Card>
        <p style={{ fontSize: 12.5, color: C.textMuted, marginTop: 14, lineHeight: 1.5 }}>
          Click an element below the model to highlight every atom of that type. Drag to orbit, scroll to zoom.
        </p>
      </div>
    </div>
  );
}

/* ======================================================================
   Simulation: Biology — Cell Explorer
   ====================================================================== */
const ORGANELLES = [
  { key: "nucleus", name: "Nucleus", fn: "Houses the cell's DNA and directs its activities.", pos: [0, 0.1, 0], r: 0.8, color: 0x6c6fae },
  { key: "mito", name: "Mitochondria", fn: "Converts nutrients into usable energy (ATP).", pos: [1.55, 0.55, 0.5], r: 0.3, color: 0xe76f51 },
  { key: "mito2", name: "Mitochondria", fn: "Converts nutrients into usable energy (ATP).", pos: [-1.3, -0.9, -0.7], r: 0.26, color: 0xe76f51 },
  { key: "er", name: "Endoplasmic Reticulum", fn: "Transports proteins and lipids through the cell.", pos: [-1.5, 0.7, 0.3], r: 0.38, color: 0x8fd9cf },
  { key: "golgi", name: "Golgi Apparatus", fn: "Packages and ships proteins to their destination.", pos: [0.5, -1.5, -0.4], r: 0.34, color: 0xf4a261 },
  { key: "ribosome", name: "Ribosomes", fn: "Builds proteins from amino acids.", pos: [-1.1, 1.35, -0.9], r: 0.12, color: 0xe9c46a },
  { key: "vacuole", name: "Vacuole", fn: "Stores water, nutrients, and waste.", pos: [1.3, -0.95, 0.85], r: 0.38, color: 0x83c5be },
];

function BiologySim() {
  const [selected, setSelected] = useState(null);
  const paramsRef = useLiveRef({ selected });
  const meshMapRef = useRef({});

  const setup = useCallback(({ scene }) => {
    const group = new THREE.Group();
    scene.add(group);

    const membrane = new THREE.Mesh(new THREE.SphereGeometry(2.35, 40, 40), new THREE.MeshPhysicalMaterial({ color: 0xbfe3dc, transparent: true, opacity: 0.14, roughness: 0.3, side: THREE.DoubleSide }));
    group.add(membrane);

    const meshMap = {};
    ORGANELLES.forEach((o) => {
      const mesh = new THREE.Mesh(new THREE.SphereGeometry(o.r, 22, 22), new THREE.MeshStandardMaterial({ color: o.color, roughness: 0.45 }));
      mesh.position.set(o.pos[0], o.pos[1], o.pos[2]);
      group.add(mesh);
      meshMap[o.key] = mesh;
    });
    meshMapRef.current = meshMap;

    scene.add(new THREE.HemisphereLight(0xffffff, 0x0a1420, 1.2));
    const dir = new THREE.DirectionalLight(0xffffff, 0.6);
    dir.position.set(4, 5, 3);
    scene.add(dir);

    return { group };
  }, []);

  const onFrame = useCallback(({ group, t }) => {
    if (group) group.rotation.y = t * 0.22;
    const p = paramsRef.current;
    Object.keys(meshMapRef.current).forEach((key) => {
      const mesh = meshMapRef.current[key];
      const isHi = p.selected === key;
      const s = isHi ? 1.35 + Math.sin(t * 5) * 0.08 : 1;
      mesh.scale.setScalar(s);
    });
  }, []);

  const uniqueList = [];
  const seen = new Set();
  ORGANELLES.forEach((o) => { if (!seen.has(o.name)) { seen.add(o.name); uniqueList.push(o); } });

  return (
    <div style={{ display: "grid", gridTemplateColumns: "1.5fr 1fr", gap: 20 }}>
      <div>
        <ThreeStage setup={setup} onFrame={onFrame} height={340} bg="#0B1B2B" />
        <p style={{ fontSize: 12.5, color: C.textMuted, marginTop: 14, lineHeight: 1.5 }}>
          Select an organelle from the list to highlight it inside the cell. Drag to orbit, scroll to zoom.
        </p>
      </div>
      <div className="tg-scroll" style={{ maxHeight: 380, overflowY: "auto", paddingRight: 4 }}>
        {uniqueList.map((o) => (
          <button key={o.key} className="tg-legend-btn" onClick={() => setSelected(selected === o.key ? null : o.key)}
            style={{ width: "100%", textAlign: "left", display: "flex", gap: 12, alignItems: "flex-start", padding: 12, borderRadius: 12, marginBottom: 8, cursor: "pointer", border: "1px solid " + (selected === o.key ? C.teal : C.border), background: selected === o.key ? C.tealPale : "#fff", fontFamily: FONT }}>
            <span style={{ width: 14, height: 14, borderRadius: "50%", marginTop: 3, flexShrink: 0, background: "#" + o.color.toString(16).padStart(6, "0") }} />
            <span>
              <div style={{ fontWeight: 700, fontSize: 13.5, color: C.navy }}>{o.name}</div>
              <div style={{ fontSize: 12, color: C.textMuted, marginTop: 2, lineHeight: 1.4 }}>{o.fn}</div>
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}

/* ======================================================================
   Simulation: Geography — Plate Tectonics
   ====================================================================== */
const BOUNDARY_INFO = {
  convergent: { name: "Convergent Boundary", desc: "Plates collide. One may be forced beneath the other, or both crumple upward — building mountain ranges like the Himalayas." },
  divergent: { name: "Divergent Boundary", desc: "Plates pull apart. Magma rises to fill the gap and forms new crust — like the Mid-Atlantic Ridge." },
  transform: { name: "Transform Boundary", desc: "Plates slide past each other horizontally, building up stress that releases as earthquakes — like the San Andreas Fault." },
};

function GeographySim() {
  const [boundary, setBoundary] = useState("convergent");
  const [isPlaying, setIsPlaying] = useState(false);
  const [playToken, setPlayToken] = useState(0);
  const paramsRef = useLiveRef({ boundary, isPlaying, playToken });
  const animRef = useRef({ token: -1, startT: 0 });

  const setup = useCallback(({ scene }) => {
    const mantle = new THREE.Mesh(new THREE.BoxGeometry(9, 1.4, 3), new THREE.MeshStandardMaterial({ color: 0x8a3324, roughness: 0.9 }));
    mantle.position.y = -1.5;
    scene.add(mantle);

    const leftPlate = new THREE.Mesh(new THREE.BoxGeometry(3.8, 0.55, 2.6), new THREE.MeshStandardMaterial({ color: 0x577590, roughness: 0.6 }));
    leftPlate.position.set(-2.05, -0.5, 0);
    scene.add(leftPlate);

    const rightPlate = new THREE.Mesh(new THREE.BoxGeometry(3.8, 0.55, 2.6), new THREE.MeshStandardMaterial({ color: 0x457b9d, roughness: 0.6 }));
    rightPlate.position.set(2.05, -0.5, 0);
    scene.add(rightPlate);

    const mountain = new THREE.Mesh(new THREE.ConeGeometry(0.55, 1.1, 4), new THREE.MeshStandardMaterial({ color: 0xeef2f4, roughness: 0.8 }));
    mountain.position.set(0, -0.2, 0);
    mountain.scale.set(0.01, 0.01, 0.01);
    scene.add(mountain);

    const magma = new THREE.Mesh(new THREE.ConeGeometry(0.4, 1, 12), new THREE.MeshStandardMaterial({ color: 0xe76f51, emissive: 0xe76f51, emissiveIntensity: 0.5 }));
    magma.position.set(0, -1.8, 0);
    magma.scale.set(0.01, 0.01, 0.01);
    scene.add(magma);

    scene.add(new THREE.HemisphereLight(0xffffff, 0x1a0a05, 1.1));
    const dir = new THREE.DirectionalLight(0xffffff, 0.6);
    dir.position.set(4, 6, 4);
    scene.add(dir);

    return { leftPlate, rightPlate, mountain, magma, baseLX: -2.05, baseRX: 2.05 };
  }, []);

  const onFrame = useCallback(({ t, leftPlate, rightPlate, mountain, magma, baseLX, baseRX }) => {
    const p = paramsRef.current;
    const anim = animRef.current;
    if (anim.token !== p.playToken) { anim.token = p.playToken; anim.startT = t; }
    let progress = 0;
    if (p.isPlaying) {
      const dur = 3.2;
      progress = Math.min((t - anim.startT) / dur, 1);
    }

    if (p.boundary === "convergent") {
      leftPlate.position.x = baseLX + progress * 0.55;
      rightPlate.position.x = baseRX - progress * 0.55;
      rightPlate.position.y = -0.5 - progress * 0.35;
      leftPlate.position.z = 0; rightPlate.position.z = 0;
      mountain.scale.set(progress, progress * 1.3, progress);
      magma.scale.set(0.01, 0.01, 0.01);
    } else if (p.boundary === "divergent") {
      leftPlate.position.x = baseLX - progress * 0.7;
      rightPlate.position.x = baseRX + progress * 0.7;
      rightPlate.position.y = -0.5;
      leftPlate.position.z = 0; rightPlate.position.z = 0;
      mountain.scale.set(0.01, 0.01, 0.01);
      magma.position.y = -1.8 + progress * 1.55;
      magma.scale.set(progress * 0.9, progress, progress * 0.9);
    } else {
      const shake = p.isPlaying ? Math.sin(t * 14) * 0.03 : 0;
      leftPlate.position.x = baseLX;
      rightPlate.position.x = baseRX;
      rightPlate.position.y = -0.5;
      leftPlate.position.z = progress * 0.9 + shake;
      rightPlate.position.z = -progress * 0.9 - shake;
      mountain.scale.set(0.01, 0.01, 0.01);
      magma.scale.set(0.01, 0.01, 0.01);
    }
  }, []);

  const info = BOUNDARY_INFO[boundary];

  return (
    <div style={{ display: "grid", gridTemplateColumns: "1.5fr 1fr", gap: 20 }}>
      <div>
        <ThreeStage setup={setup} onFrame={onFrame} height={340} bg="#12202E" />
        <Button icon={isPlaying ? RotateCcw : Play} onClick={() => { setIsPlaying(true); setPlayToken((v) => v + 1); }} style={{ marginTop: 14 }}>
          {isPlaying ? "Replay" : "Play"} boundary motion
        </Button>
      </div>
      <div>
        <Field label="Boundary type">
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {Object.keys(BOUNDARY_INFO).map((k) => <Chip key={k} active={boundary === k} onClick={() => { setBoundary(k); setIsPlaying(false); }}>{BOUNDARY_INFO[k].name}</Chip>)}
          </div>
        </Field>
        <Card style={{ padding: 16, background: C.tealPale, border: "none" }}>
          <div style={{ fontSize: 13, color: C.tealDark, lineHeight: 1.55 }}>{info.desc}</div>
        </Card>
      </div>
    </div>
  );
}

/* ======================================================================
   Simulations gallery view
   ====================================================================== */
const SIM_SUBJECTS = [
  { key: "physics", name: "Physics", icon: Atom, color: C.coral, desc: "Explore projectile motion — angle, velocity, and gravity, live.", maps: "Forces & Motion · Grades 6–12" },
  { key: "chemistry", name: "Chemistry", icon: FlaskConical, color: C.navy, desc: "Rotate ball-and-stick models of common molecules.", maps: "Matter & Bonding · Grades 6–12" },
  { key: "biology", name: "Biology", icon: Dna, color: C.teal, desc: "Explore a labeled 3D animal cell, organelle by organelle.", maps: "Cell Structure · Grades 6–12" },
  { key: "geography", name: "Geography", icon: Globe2, color: C.purple, desc: "Animate convergent, divergent, and transform plate boundaries.", maps: "Earth Systems · Grades 6–12" },
];

function SimulationsView() {
  const [active, setActive] = useState(null);

  if (active) {
    const subj = SIM_SUBJECTS.find((s) => s.key === active);
    return (
      <div className="tg-fade">
        <button onClick={() => setActive(null)} style={{ display: "flex", alignItems: "center", gap: 6, background: "none", border: "none", color: C.textMuted, fontSize: 13, fontWeight: 600, padding: "6px 0", marginBottom: 16, fontFamily: FONT, cursor: "pointer" }}>
          <ArrowLeft size={15} /> Back to simulations
        </button>
        <SectionHeader eyebrow="3D Simulation" title={subj.name} description={"Maps to: " + subj.maps} />
        <Card style={{ padding: 22 }}>
          {active === "physics" && <PhysicsSim />}
          {active === "chemistry" && <ChemistrySim />}
          {active === "biology" && <BiologySim />}
          {active === "geography" && <GeographySim />}
        </Card>
      </div>
    );
  }

  return (
    <div>
      <SectionHeader eyebrow="Product" title="3D Concept Simulations" description="Browser-based, curriculum-mapped simulations students can manipulate — no installs required." />
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))", gap: 18 }}>
        {SIM_SUBJECTS.map((s) => (
          <Card key={s.key} hover onClick={() => setActive(s.key)} style={{ padding: 22, cursor: "pointer" }}>
            <div style={{ width: 52, height: 52, borderRadius: 14, background: s.color, display: "flex", alignItems: "center", justifyContent: "center", marginBottom: 14 }}>
              <s.icon size={26} color="#fff" />
            </div>
            <div style={{ fontWeight: 800, fontSize: 17, color: C.navy, marginBottom: 6 }}>{s.name}</div>
            <div style={{ fontSize: 13, color: C.textMuted, lineHeight: 1.5, marginBottom: 14 }}>{s.desc}</div>
            <div style={{ display: "flex", alignItems: "center", gap: 6, color: C.teal, fontSize: 13, fontWeight: 700 }}>
              Open simulation <ArrowRight size={14} />
            </div>
          </Card>
        ))}
      </div>
    </div>
  );
}

/* ======================================================================
   Home view
   ====================================================================== */
function QuickAction({ icon: Icon, title, desc, color, onClick }) {
  return (
    <Card hover onClick={onClick} style={{ padding: 16, cursor: "pointer" }}>
      <div style={{ width: 38, height: 38, borderRadius: 10, background: color, display: "flex", alignItems: "center", justifyContent: "center", marginBottom: 10 }}>
        <Icon size={18} color="#fff" />
      </div>
      <div style={{ fontWeight: 700, fontSize: 13.5, color: C.navy, marginBottom: 3 }}>{title}</div>
      <div style={{ fontSize: 12, color: C.textMuted }}>{desc}</div>
    </Card>
  );
}

function HomeView({ classes, students, contentLibrary, diagnosticReports, photoNotes, onNavigate }) {
  const recent = [
    ...contentLibrary.map((c) => ({ kind: "content", title: c.topic, sub: c.contentType, date: c.createdAt })),
    ...diagnosticReports.map((r) => ({ kind: "report", title: r.studentName, sub: "Diagnostic report", date: r.createdAt })),
    ...photoNotes.map((p) => ({ kind: "photo", title: (p.sections && p.sections["TITLE"]) || p.fileName || "Photo notes", sub: "Photo notes", date: p.createdAt })),
  ].sort((a, b) => new Date(b.date) - new Date(a.date)).slice(0, 6);

  return (
    <div>
      <SectionHeader eyebrow="Overview" title={"Good to see you, " + TEACHER_NAME.split(" ")[0]} description="Here's what's happening across your classes today." />

      <Card style={{ padding: 18, marginBottom: 22, display: "flex", gap: 12, alignItems: "flex-start", background: C.tealPale, border: "none" }}>
        <Info size={18} color={C.tealDark} style={{ flexShrink: 0, marginTop: 1 }} />
        <div style={{ fontSize: 13, color: C.tealDark, lineHeight: 1.55 }}>
          This is an interactive prototype. <b>Content Generator</b>, <b>AI Chat</b>, <b>Photo Notes</b>, and <b>Diagnostics</b> call the Claude API live — try them.
          Classes, rosters, and analytics use sample data stored in your browser, which you're free to edit.
        </div>
      </Card>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 16, marginBottom: 26 }}>
        <StatCard icon={Users} label="Classes" value={classes.length} color={C.navy} />
        <StatCard icon={GraduationCap} label="Students" value={students.length} color={C.teal} />
        <StatCard icon={FileText} label="Content generated" value={contentLibrary.length} color={C.coral} />
        <StatCard icon={Target} label="Diagnostic reports" value={diagnosticReports.length} color={C.purple} />
        <StatCard icon={Camera} label="Photo notes" value={photoNotes.length} color={C.amber} />
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "2fr 1.3fr", gap: 22 }}>
        <div>
          <h3 style={{ fontSize: 14, fontWeight: 800, color: C.navy, marginBottom: 12 }}>Quick actions</h3>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(190px,1fr))", gap: 14 }}>
            <QuickAction icon={Sparkles} title="Generate content" desc="Draft a test or worksheet with AI" color={C.coral} onClick={() => onNavigate("generator")} />
            <QuickAction icon={MessageSquare} title="Chat with AI" desc="Ask anything, get quick help" color={C.purple} onClick={() => onNavigate("chat")} />
            <QuickAction icon={Camera} title="Photo notes" desc="Turn a photo into study notes" color={C.amber} onClick={() => onNavigate("photonotes")} />
            <QuickAction icon={Box} title="Open a simulation" desc="Physics, chemistry, biology, geography" color={C.teal} onClick={() => onNavigate("simulations")} />
            <QuickAction icon={Target} title="Run a diagnostic" desc="See where a student needs help" color={C.navy} onClick={() => onNavigate("diagnostics")} />
          </div>

          <h3 style={{ fontSize: 14, fontWeight: 800, color: C.navy, margin: "26px 0 12px" }}>Your classes</h3>
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {classes.map((c) => {
              const roster = students.filter((s) => s.classId === c.id);
              return (
                <Card key={c.id} hover onClick={() => onNavigate("classes")} style={{ padding: 16, cursor: "pointer", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <div>
                    <div style={{ fontWeight: 700, fontSize: 14, color: C.navy }}>{c.name}</div>
                    <div style={{ fontSize: 12.5, color: C.textMuted, marginTop: 2 }}>{c.period} · Grade {c.grade} · {roster.length} students</div>
                  </div>
                  <ChevronRight size={16} color={C.textFaint} />
                </Card>
              );
            })}
          </div>
        </div>

        <div>
          <h3 style={{ fontSize: 14, fontWeight: 800, color: C.navy, marginBottom: 12 }}>Recent activity</h3>
          <Card style={{ padding: recent.length ? 6 : 0 }}>
            {recent.length === 0 ? (
              <EmptyState icon={Clock} title="Nothing yet" description="Generate content, chat, or run a diagnostic to see activity here." />
            ) : (
              recent.map((r, i) => {
                const iconBg = r.kind === "content" ? C.coralLight : r.kind === "photo" ? "#FBF0DD" : C.tealPale;
                const IconEl = r.kind === "content" ? FileText : r.kind === "photo" ? Camera : Target;
                const iconColor = r.kind === "content" ? C.coral : r.kind === "photo" ? C.amber : C.tealDark;
                return (
                  <div key={i} style={{ display: "flex", gap: 12, alignItems: "flex-start", padding: "12px 12px", borderBottom: i < recent.length - 1 ? "1px solid " + C.border : "none" }}>
                    <div style={{ width: 32, height: 32, borderRadius: 9, background: iconBg, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                      <IconEl size={15} color={iconColor} />
                    </div>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: 13, fontWeight: 700, color: C.navy, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{r.title}</div>
                      <div style={{ fontSize: 11.5, color: C.textMuted, marginTop: 1 }}>{r.sub} · {timeAgo(r.date)}</div>
                    </div>
                  </div>
                );
              })
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}

/* ======================================================================
   Classes view
   ====================================================================== */
function ClassesView({ classes, students, onAddClass, onAddStudent }) {
  const [selectedId, setSelectedId] = useState(classes[0] ? classes[0].id : null);
  const [showAddClass, setShowAddClass] = useState(false);
  const [showAddStudent, setShowAddStudent] = useState(false);
  const [newClass, setNewClass] = useState({ name: "", subject: "", grade: "", period: "" });
  const [newStudentName, setNewStudentName] = useState("");

  const selectedClass = classes.find((c) => c.id === selectedId);
  const roster = students.filter((s) => s.classId === selectedId);

  const submitClass = async () => {
    if (!newClass.name.trim()) return;
    const id = "c" + Date.now();
    await onAddClass({ id, name: newClass.name, subject: newClass.subject || "General", grade: newClass.grade || "—", period: newClass.period || "—", topics: ["Unit 1", "Unit 2", "Unit 3"] });
    setNewClass({ name: "", subject: "", grade: "", period: "" });
    setShowAddClass(false);
    setSelectedId(id);
  };
  const submitStudent = async () => {
    if (!newStudentName.trim() || !selectedClass) return;
    const history = selectedClass.topics.map((topic) => ({ topic, score: 70, maxScore: 100, date: new Date().toISOString().slice(0, 10) }));
    await onAddStudent({ id: selectedClass.id + "-s" + Date.now(), classId: selectedClass.id, name: newStudentName, history });
    setNewStudentName("");
    setShowAddStudent(false);
  };

  return (
    <div>
      <SectionHeader eyebrow="Classes" title="Your classes & rosters" description="Sample classes you can edit — add your own classes and students." right={<Button icon={Plus} onClick={() => setShowAddClass(true)}>Add class</Button>} />

      {showAddClass && (
        <Card style={{ padding: 18, marginBottom: 20 }}>
          <div style={{ display: "grid", gridTemplateColumns: "2fr 1fr 1fr 1fr auto", gap: 12, alignItems: "flex-end" }}>
            <Field label="Class name"><TextInput value={newClass.name} onChange={(e) => setNewClass({ ...newClass, name: e.target.value })} placeholder="e.g. Chemistry" /></Field>
            <Field label="Subject"><TextInput value={newClass.subject} onChange={(e) => setNewClass({ ...newClass, subject: e.target.value })} placeholder="Chemistry" /></Field>
            <Field label="Grade"><TextInput value={newClass.grade} onChange={(e) => setNewClass({ ...newClass, grade: e.target.value })} placeholder="9" /></Field>
            <Field label="Period"><TextInput value={newClass.period} onChange={(e) => setNewClass({ ...newClass, period: e.target.value })} placeholder="Period 2" /></Field>
            <Button onClick={submitClass} style={{ marginBottom: 16 }}>Save</Button>
          </div>
        </Card>
      )}

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(230px,1fr))", gap: 14, marginBottom: 26 }}>
        {classes.map((c) => {
          const count = students.filter((s) => s.classId === c.id).length;
          const isSel = selectedId === c.id;
          return (
            <Card key={c.id} hover onClick={() => setSelectedId(c.id)} style={{ padding: 18, cursor: "pointer", border: "1px solid " + (isSel ? C.teal : C.border), background: isSel ? C.tealPale : "#fff" }}>
              <Badge>{c.subject}</Badge>
              <div style={{ fontWeight: 800, fontSize: 15.5, color: C.navy, margin: "10px 0 3px" }}>{c.name}</div>
              <div style={{ fontSize: 12.5, color: C.textMuted }}>{c.period} · Grade {c.grade} · {count} students</div>
            </Card>
          );
        })}
      </div>

      {selectedClass && (
        <div>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 14 }}>
            <h3 style={{ fontSize: 15, fontWeight: 800, color: C.navy, margin: 0 }}>{selectedClass.name} roster</h3>
            <Button variant="ghost" icon={UserPlus} onClick={() => setShowAddStudent(true)}>Add student</Button>
          </div>

          {showAddStudent && (
            <Card style={{ padding: 16, marginBottom: 16, display: "flex", gap: 12, alignItems: "flex-end" }}>
              <div style={{ flex: 1 }}>
                <Field label="Student name"><TextInput value={newStudentName} onChange={(e) => setNewStudentName(e.target.value)} placeholder="Full name" /></Field>
              </div>
              <Button onClick={submitStudent} style={{ marginBottom: 16 }}>Add</Button>
            </Card>
          )}

          {roster.length === 0 ? (
            <Card style={{ padding: 6 }}><EmptyState icon={UserPlus} title="No students yet" description="Add your first student to this class." /></Card>
          ) : (
            <Card style={{ overflow: "hidden" }}>
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13.5 }}>
                <thead>
                  <tr style={{ background: C.bg, textAlign: "left" }}>
                    <th style={thStyle}>Student</th>
                    <th style={thStyle}>Average</th>
                    <th style={thStyle}>Topics tracked</th>
                  </tr>
                </thead>
                <tbody>
                  {roster.map((s) => {
                    const avg = Math.round(s.history.reduce((a, h) => a + h.score, 0) / (s.history.length || 1));
                    const bp = scoreBadgeProps(avg);
                    return (
                      <tr key={s.id} style={{ borderTop: "1px solid " + C.border }}>
                        <td style={tdStyle}>
                          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                            <div style={{ width: 28, height: 28, borderRadius: "50%", background: C.navy, color: "#fff", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 11, fontWeight: 700 }}>
                              {s.name.split(" ").map((n) => n[0]).slice(0, 2).join("")}
                            </div>
                            <span style={{ fontWeight: 600, color: C.text }}>{s.name}</span>
                          </div>
                        </td>
                        <td style={tdStyle}><Badge color={bp.color} bg={bp.bg}>{avg}%</Badge></td>
                        <td style={tdStyle}>{s.history.length}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </Card>
          )}
        </div>
      )}
    </div>
  );
}

/* ======================================================================
   Content Generator view
   ====================================================================== */
const SUBJECT_OPTIONS = ["Math", "Physics", "Chemistry", "Biology", "Geography", "English / Language Arts", "History"];
const CONTENT_TYPES = ["Test / Quiz", "Homework Set", "Classwork Worksheet", "Group Activity"];
const DIFFICULTIES = ["Easy", "Medium", "Hard"];
const GEN_SYSTEM_PROMPT = [
  "You are the content-generation engine inside \"Teacher Guide,\" an AI platform for teachers.",
  "A teacher will describe a piece of instructional content they need. Produce a classroom-ready draft.",
  "Rules:",
  "- Keep the ENTIRE response under 650 words.",
  "- Structure the response with these exact section labels, each on its own line, in this order: TITLE:, INSTRUCTIONS:, CONTENT:, ANSWER KEY:",
  "- Only include ANSWER KEY: if the content type has defined correct answers; otherwise omit that section entirely.",
  "- Number all questions or items inside CONTENT:.",
  "- Write directly in a teacher's voice: clear and grade-appropriate.",
  "- No meta-commentary about being an AI.",
].join("\n");

function GeneratorView({ contentLibrary, onAdd, onRemove }) {
  const [subject, setSubject] = useState("Physics");
  const [grade, setGrade] = useState("8");
  const [topic, setTopic] = useState("");
  const [contentType, setContentType] = useState(CONTENT_TYPES[0]);
  const [difficulty, setDifficulty] = useState("Medium");
  const [numQuestions, setNumQuestions] = useState(5);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [result, setResult] = useState(null);
  const [activeLibId, setActiveLibId] = useState(null);

  const generate = async () => {
    if (!topic.trim()) { setError("Add a topic before generating."); return; }
    setLoading(true); setError(null);
    const userPrompt = "Create a " + difficulty.toLowerCase() + "-difficulty " + contentType + " for a Grade " + grade + " " + subject + " class on the topic \"" + topic + "\". Include " + numQuestions + " questions or items.";
    try {
      const text = await callClaude(userPrompt, GEN_SYSTEM_PROMPT);
      const sections = parseSections(text, ["TITLE:", "INSTRUCTIONS:", "CONTENT:", "ANSWER KEY:"]);
      const item = { id: "gc" + Date.now(), subject, grade, topic, contentType, difficulty, numQuestions, raw: text, sections, createdAt: new Date().toISOString() };
      setResult(item);
      setActiveLibId(item.id);
      await onAdd(item);
    } catch (e) {
      setError(e.message || "Something went wrong. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  const hasSections = result && (result.sections["TITLE"] || result.sections["INSTRUCTIONS"] || result.sections["CONTENT"]);

  return (
    <div>
      <SectionHeader eyebrow="Product" title="Content Generator" description="Describe what you need — Teacher Guide drafts it live, ready for your review." />
      <div style={{ display: "grid", gridTemplateColumns: "340px 1fr", gap: 22, alignItems: "flex-start" }}>
        <Card style={{ padding: 20 }}>
          <Field label="Subject"><Select value={subject} onChange={(e) => setSubject(e.target.value)} options={SUBJECT_OPTIONS} /></Field>
          <Field label="Grade level"><Select value={grade} onChange={(e) => setGrade(e.target.value)} options={["K", "1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11", "12"]} /></Field>
          <Field label="Topic"><TextInput value={topic} onChange={(e) => setTopic(e.target.value)} placeholder="e.g. Newton's Second Law" /></Field>
          <Field label="Content type"><Select value={contentType} onChange={(e) => setContentType(e.target.value)} options={CONTENT_TYPES} /></Field>
          <Field label="Difficulty">
            <div style={{ display: "flex", gap: 8 }}>{DIFFICULTIES.map((d) => <Chip key={d} active={difficulty === d} onClick={() => setDifficulty(d)}>{d}</Chip>)}</div>
          </Field>
          <Field label={"Number of questions: " + numQuestions}>
            <input type="range" className="tg-range" min={3} max={8} step={1} value={numQuestions} onChange={(e) => setNumQuestions(Number(e.target.value))} style={{ width: "100%" }} />
          </Field>
          {error && (
            <div style={{ display: "flex", gap: 8, alignItems: "flex-start", background: C.coralLight, color: C.coral, padding: 10, borderRadius: 9, fontSize: 12.5, marginBottom: 14 }}>
              <AlertCircle size={15} style={{ flexShrink: 0, marginTop: 1 }} /> {error}
            </div>
          )}
          <Button onClick={generate} disabled={loading} icon={loading ? undefined : Sparkles} style={{ width: "100%" }}>
            {loading ? <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}><Spinner /> Generating…</span> : "Generate with AI"}
          </Button>
        </Card>

        <div>
          {result ? (
            <Card key={result.id} style={{ padding: 0, overflow: "hidden" }} hover={false}>
              <div style={{ padding: "18px 24px", borderBottom: "1px solid " + C.border, display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12 }}>
                <div>
                  <Badge>{result.contentType}</Badge>
                  <div style={{ fontWeight: 800, fontSize: 17, color: C.navy, marginTop: 8 }}>{(result.sections["TITLE"] || result.topic).trim()}</div>
                </div>
                <div style={{ display: "flex", gap: 8, flexShrink: 0 }}>
                  <Button variant="ghost" icon={Copy} onClick={() => { if (navigator.clipboard) navigator.clipboard.writeText(result.raw); }}>Copy</Button>
                  <Button variant="ghost" icon={Trash2} onClick={() => { onRemove(result.id); setResult(null); }}>Delete</Button>
                </div>
              </div>
              <div className="tg-scroll" style={{ padding: 24, maxHeight: 480, overflowY: "auto" }}>
                {hasSections ? (
                  <>
                    {result.sections["INSTRUCTIONS"] && <div style={{ marginBottom: 18 }}><div style={docLabelStyle}>Instructions</div><div style={docTextStyle}>{result.sections["INSTRUCTIONS"]}</div></div>}
                    {result.sections["CONTENT"] && <div style={{ marginBottom: 18 }}><div style={docLabelStyle}>Content</div><div style={docTextStyle}>{result.sections["CONTENT"]}</div></div>}
                    {result.sections["ANSWER KEY"] && <div><div style={docLabelStyle}>Answer key</div><div style={{ ...docTextStyle, background: C.tealPale, padding: 14, borderRadius: 10 }}>{result.sections["ANSWER KEY"]}</div></div>}
                  </>
                ) : (
                  <div style={docTextStyle}>{result.raw}</div>
                )}
              </div>
            </Card>
          ) : (
            <Card style={{ minHeight: 320, display: "flex", alignItems: "center" }}>
              <EmptyState icon={Sparkles} title="Nothing generated yet" description="Fill in the form and generate your first piece of content — it calls Claude live." />
            </Card>
          )}
        </div>
      </div>

      <h3 style={{ fontSize: 14, fontWeight: 800, color: C.navy, margin: "28px 0 12px" }}>Your library ({contentLibrary.length})</h3>
      {contentLibrary.length === 0 ? (
        <Card style={{ padding: 6 }}><EmptyState icon={BookOpen} title="Your library is empty" description="Everything you generate is saved here for later." /></Card>
      ) : (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(230px,1fr))", gap: 12 }}>
          {contentLibrary.map((item) => (
            <Card key={item.id} hover onClick={() => { setResult(item); setActiveLibId(item.id); }} style={{ padding: 15, cursor: "pointer", border: "1px solid " + (activeLibId === item.id ? C.teal : C.border) }}>
              <Badge>{item.contentType}</Badge>
              <div style={{ fontWeight: 700, fontSize: 13.5, color: C.navy, margin: "8px 0 3px" }}>{item.topic}</div>
              <div style={{ fontSize: 11.5, color: C.textMuted }}>{item.subject} · Grade {item.grade} · {timeAgo(item.createdAt)}</div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}

/* ======================================================================
   AI Chat view
   ====================================================================== */
const CHAT_SYSTEM_PROMPT = [
  "You are the AI assistant inside \"Teacher Guide,\" here to help a teacher with anything related to their work: lesson ideas, classroom management, explaining a concept simply, rewording feedback, brainstorming, rubrics, or general teaching questions.",
  "Rules:",
  "- Keep responses concise and practical — under 300 words unless the teacher clearly asks for something longer.",
  "- Speak like a knowledgeable, friendly colleague, not a formal encyclopedia.",
  "- Use short paragraphs or a simple list where it genuinely helps.",
  "- No meta-commentary about being an AI.",
].join("\n");
const CHAT_SUGGESTIONS = [
  "Give me 3 warm-up activities for Monday morning",
  "Explain photosynthesis in one simple paragraph",
  "How do I word feedback on a late assignment, kindly but firmly?",
  "Ideas for a 10-minute review game before a test",
];

function ChatView() {
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const scrollRef = useRef(null);

  useEffect(() => {
    (async () => {
      const saved = await loadJSON("tg-chat-messages", []);
      setMessages(saved);
    })();
  }, []);

  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
  }, [messages, loading]);

  const send = async (presetText) => {
    const content = (presetText != null ? presetText : input).trim();
    if (!content || loading) return;
    const userMsg = { id: "m" + Date.now(), role: "user", content };
    const next = [...messages, userMsg];
    setMessages(next);
    setInput("");
    setError(null);
    setLoading(true);
    saveJSON("tg-chat-messages", next);
    try {
      const history = next.slice(-12).map((m) => ({ role: m.role, content: m.content }));
      const reply = await callClaudeMessages(history, CHAT_SYSTEM_PROMPT);
      const aiMsg = { id: "m" + (Date.now() + 1), role: "assistant", content: reply };
      const withReply = [...next, aiMsg];
      setMessages(withReply);
      saveJSON("tg-chat-messages", withReply);
    } catch (e) {
      setError(e.message || "Something went wrong. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  const clearChat = () => {
    setMessages([]);
    saveJSON("tg-chat-messages", []);
  };

  const onKeyDown = (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      send();
    }
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%" }}>
      <SectionHeader
        eyebrow="Product"
        title="AI Chat"
        description="Ask anything — lesson ideas, classroom strategies, quick explanations."
        right={messages.length > 0 ? <Button variant="ghost" icon={Trash2} onClick={clearChat}>Clear chat</Button> : null}
      />

      <Card style={{ flex: 1, display: "flex", flexDirection: "column", padding: 0, overflow: "hidden", minHeight: 460 }}>
        <div ref={scrollRef} className="tg-scroll" style={{ flex: 1, overflowY: "auto", padding: 20 }}>
          {messages.length === 0 ? (
            <div style={{ height: "100%", minHeight: 340, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", textAlign: "center", padding: "20px 10px" }}>
              <div style={{ width: 52, height: 52, borderRadius: 16, background: C.tealPale, display: "flex", alignItems: "center", justifyContent: "center", marginBottom: 14 }}>
                <MessageSquare size={24} color={C.teal} />
              </div>
              <div style={{ fontWeight: 700, color: C.navy, fontSize: 15, marginBottom: 4 }}>Ask me anything</div>
              <div style={{ fontSize: 13, color: C.textMuted, maxWidth: 340, marginBottom: 18 }}>Lesson ideas, classroom strategies, quick explanations — try one below or type your own.</div>
              <div style={{ display: "flex", flexDirection: "column", gap: 8, width: "100%", maxWidth: 420 }}>
                {CHAT_SUGGESTIONS.map((s, i) => (
                  <button key={i} className="tg-legend-btn" onClick={() => send(s)}
                    style={{ textAlign: "left", padding: "10px 14px", borderRadius: 10, border: "1px solid " + C.border, background: "#fff", fontSize: 12.5, color: C.text, fontFamily: FONT, cursor: "pointer" }}>
                    {s}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((m) => (
              <div key={m.id} style={{ display: "flex", justifyContent: m.role === "user" ? "flex-end" : "flex-start", marginBottom: 14 }}>
                {m.role === "assistant" && (
                  <div style={{ width: 28, height: 28, borderRadius: "50%", background: C.teal, display: "flex", alignItems: "center", justifyContent: "center", marginRight: 10, flexShrink: 0 }}>
                    <Sparkles size={14} color="#fff" />
                  </div>
                )}
                <div style={{
                  maxWidth: "72%", padding: "10px 14px", borderRadius: 14,
                  borderTopRightRadius: m.role === "user" ? 4 : 14, borderTopLeftRadius: m.role === "assistant" ? 4 : 14,
                  background: m.role === "user" ? C.navy : "#fff",
                  color: m.role === "user" ? "#fff" : C.text,
                  border: m.role === "assistant" ? "1px solid " + C.border : "none",
                  fontSize: 13.5, lineHeight: 1.55, whiteSpace: "pre-wrap",
                }}>
                  {m.content}
                </div>
              </div>
            ))
          )}
          {loading && (
            <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
              <div style={{ width: 28, height: 28, borderRadius: "50%", background: C.teal, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                <Sparkles size={14} color="#fff" />
              </div>
              <div style={{ padding: "10px 14px", borderRadius: 14, borderTopLeftRadius: 4, background: "#fff", border: "1px solid " + C.border, display: "flex" }}>
                <Spinner size={14} color={C.teal} />
              </div>
            </div>
          )}
        </div>

        {error && (
          <div style={{ display: "flex", gap: 8, alignItems: "flex-start", background: C.coralLight, color: C.coral, padding: "10px 20px", fontSize: 12.5 }}>
            <AlertCircle size={15} style={{ flexShrink: 0, marginTop: 1 }} /> {error}
          </div>
        )}

        <div style={{ borderTop: "1px solid " + C.border, padding: 14, display: "flex", gap: 10, alignItems: "flex-end" }}>
          <textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={onKeyDown}
            placeholder="Ask Teacher Guide anything…"
            rows={2}
            style={{ ...inputStyle, resize: "none", flex: 1, fontFamily: FONT, maxHeight: 90 }}
          />
          <Button icon={loading ? undefined : Send} onClick={() => send()} disabled={loading || !input.trim()} style={{ flexShrink: 0 }}>
            {loading ? <Spinner /> : "Send"}
          </Button>
        </div>
      </Card>
    </div>
  );
}

/* ======================================================================
   Photo Notes view
   ====================================================================== */
const NOTES_SYSTEM_PROMPT = [
  "You are the note-taking engine inside \"Teacher Guide.\" A teacher has uploaded a photo of classroom material — a textbook page, whiteboard, handwritten notes, worksheet, or diagram.",
  "Read everything visible in the image and produce clear, organized study notes from it.",
  "Rules:",
  "- Keep the ENTIRE response under 600 words.",
  "- Structure the response with these exact section labels, each on its own line, in this order: TITLE:, SUMMARY:, KEY POINTS:, VOCABULARY:",
  "- TITLE: a short descriptive title for what the image shows.",
  "- SUMMARY: 2-4 sentences capturing the main idea.",
  "- KEY POINTS: a numbered list of the important facts, steps, or ideas from the image.",
  "- VOCABULARY: key terms visible with a one-line definition each; omit this section entirely if there are none.",
  "- If parts of the image are unclear or illegible, say so plainly rather than guessing.",
  "- No meta-commentary about being an AI.",
].join("\n");
const NOTES_LABELS = ["TITLE:", "SUMMARY:", "KEY POINTS:", "VOCABULARY:"];

function PhotoNotesView({ history, onAdd }) {
  const [preview, setPreview] = useState(null);
  const [fileName, setFileName] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [result, setResult] = useState(null);
  const [dragOver, setDragOver] = useState(false);
  const fileInputRef = useRef(null);

  const onFileChosen = async (file) => {
    if (!file) return;
    if (!file.type || !file.type.startsWith("image/")) { setError("Please choose an image file (JPG, PNG, or WEBP)."); return; }
    if (file.size > 20 * 1024 * 1024) { setError("That photo is too large — please choose one under 20MB."); return; }
    setError(null);
    setResult(null);
    setFileName(file.name);
    try {
      const dataUrl = await resizeFileToDataURL(file, 1280, 0.85);
      setPreview(dataUrl);
    } catch (e) {
      setError(e.message || "Could not load that image.");
    }
  };

  const clearPhoto = () => {
    setPreview(null);
    setResult(null);
    setFileName(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const generate = async () => {
    if (!preview) return;
    setLoading(true);
    setError(null);
    try {
      const base64Data = preview.split(",")[1];
      const text = await callClaudeVision(base64Data, "image/jpeg", "Read this photo and produce organized study notes from it.", NOTES_SYSTEM_PROMPT);
      const sections = parseSections(text, NOTES_LABELS);
      const img = await loadImageEl(preview);
      const thumb = canvasResize(img, 140, 0.6);
      const item = { id: "pn" + Date.now(), thumb, fileName, raw: text, sections, createdAt: new Date().toISOString() };
      setResult(item);
      onAdd(item);
    } catch (e) {
      setError(e.message || "Something went wrong. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  const hasSections = result && Object.keys(result.sections).length > 0;

  return (
    <div>
      <SectionHeader eyebrow="Product" title="Photo Notes" description="Upload a photo of a textbook page, whiteboard, or worksheet — Teacher Guide reads it and writes the notes." />
      <div style={{ display: "grid", gridTemplateColumns: "340px 1fr", gap: 22, alignItems: "flex-start" }}>
        <Card style={{ padding: 20 }}>
          <input ref={fileInputRef} type="file" accept="image/*" style={{ display: "none" }} onChange={(e) => onFileChosen(e.target.files && e.target.files[0])} />
          {preview ? (
            <div style={{ position: "relative", borderRadius: 12, overflow: "hidden", border: "1px solid " + C.border, marginBottom: 14 }}>
              <img src={preview} alt="Uploaded classroom material" style={{ width: "100%", display: "block" }} />
              <button onClick={clearPhoto} style={{ position: "absolute", top: 8, right: 8, width: 28, height: 28, borderRadius: "50%", background: "rgba(15,25,40,0.65)", border: "none", display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer" }}>
                <X size={14} color="#fff" />
              </button>
            </div>
          ) : (
            <button
              onClick={() => fileInputRef.current && fileInputRef.current.click()}
              onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
              onDragLeave={() => setDragOver(false)}
              onDrop={(e) => { e.preventDefault(); setDragOver(false); const f = e.dataTransfer.files && e.dataTransfer.files[0]; if (f) onFileChosen(f); }}
              style={{ width: "100%", border: "2px dashed " + (dragOver ? C.teal : C.border), borderRadius: 12, padding: "34px 16px", background: dragOver ? C.tealPale : C.bg, display: "flex", flexDirection: "column", alignItems: "center", gap: 10, cursor: "pointer", marginBottom: 14, fontFamily: FONT }}
            >
              <div style={{ width: 44, height: 44, borderRadius: 12, background: C.tealPale, display: "flex", alignItems: "center", justifyContent: "center" }}>
                <Camera size={20} color={C.teal} />
              </div>
              <div style={{ fontSize: 13, fontWeight: 700, color: C.navy }}>Click or drag a photo here</div>
              <div style={{ fontSize: 11.5, color: C.textFaint }}>JPG, PNG, or WEBP</div>
            </button>
          )}
          {fileName && preview && <div style={{ fontSize: 12, color: C.textMuted, marginBottom: 14, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{fileName}</div>}
          {error && (
            <div style={{ display: "flex", gap: 8, alignItems: "flex-start", background: C.coralLight, color: C.coral, padding: 10, borderRadius: 9, fontSize: 12.5, marginBottom: 14 }}>
              <AlertCircle size={15} style={{ flexShrink: 0, marginTop: 1 }} /> {error}
            </div>
          )}
          <Button onClick={generate} disabled={!preview || loading} icon={loading ? undefined : Sparkles} style={{ width: "100%" }}>
            {loading ? <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}><Spinner /> Reading photo…</span> : "Generate Notes"}
          </Button>
        </Card>

        <div>
          {result ? (
            <Card style={{ padding: 0, overflow: "hidden" }}>
              <div style={{ padding: "18px 24px", borderBottom: "1px solid " + C.border }}>
                <Badge color={C.amber} bg="#FBF0DD">Photo notes</Badge>
                <div style={{ fontWeight: 800, fontSize: 17, color: C.navy, marginTop: 8 }}>{(result.sections["TITLE"] || result.fileName || "Notes").trim()}</div>
              </div>
              <div className="tg-scroll" style={{ padding: 24, maxHeight: 460, overflowY: "auto" }}>
                {hasSections ? (
                  <>
                    {result.sections["SUMMARY"] && <div style={{ marginBottom: 18 }}><div style={docLabelStyle}>Summary</div><div style={docTextStyle}>{result.sections["SUMMARY"]}</div></div>}
                    {result.sections["KEY POINTS"] && <div style={{ marginBottom: 18 }}><div style={docLabelStyle}>Key points</div><div style={docTextStyle}>{result.sections["KEY POINTS"]}</div></div>}
                    {result.sections["VOCABULARY"] && <div><div style={docLabelStyle}>Vocabulary</div><div style={{ ...docTextStyle, background: C.tealPale, padding: 14, borderRadius: 10 }}>{result.sections["VOCABULARY"]}</div></div>}
                  </>
                ) : (
                  <div style={docTextStyle}>{result.raw}</div>
                )}
              </div>
            </Card>
          ) : (
            <Card style={{ minHeight: 300, display: "flex", alignItems: "center" }}>
              <EmptyState icon={Camera} title="No notes yet" description="Upload a photo and generate notes to see them here." />
            </Card>
          )}
        </div>
      </div>

      <h3 style={{ fontSize: 14, fontWeight: 800, color: C.navy, margin: "28px 0 12px" }}>History ({history.length})</h3>
      {history.length === 0 ? (
        <Card style={{ padding: 6 }}><EmptyState icon={Camera} title="No photo notes yet" description="Everything you generate is saved here for later." /></Card>
      ) : (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px,1fr))", gap: 12 }}>
          {history.map((item) => (
            <Card key={item.id} hover onClick={() => setResult(item)} style={{ padding: 12, cursor: "pointer", display: "flex", gap: 10, alignItems: "center" }}>
              <img src={item.thumb} alt="" style={{ width: 46, height: 46, objectFit: "cover", borderRadius: 8, flexShrink: 0 }} />
              <div style={{ minWidth: 0 }}>
                <div style={{ fontWeight: 700, fontSize: 12.5, color: C.navy, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{item.sections["TITLE"] || item.fileName || "Notes"}</div>
                <div style={{ fontSize: 11, color: C.textMuted, marginTop: 3 }}>{timeAgo(item.createdAt)}</div>
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}

/* ======================================================================
   Diagnostics view
   ====================================================================== */
const DIAG_LABELS = ["CONCEPT GAPS", "WHY", "WHAT TO DO", "HOW TO IMPROVE", "TEACHER GUIDANCE"];
const DIAG_SYSTEM_PROMPT = [
  "You are the individual-student diagnostic engine inside \"Teacher Guide.\"",
  "You will receive one student's assessment history as JSON: topic, score out of 100, date.",
  "Analyze the pattern and produce a diagnostic report a teacher can act on today.",
  "Rules:",
  "- Keep the ENTIRE response under 650 words.",
  "- Structure the response with these exact section labels, each on its own line, in this order: CONCEPT GAPS:, WHY:, WHAT TO DO:, HOW TO IMPROVE:, TEACHER GUIDANCE:",
  "- Reference the actual topic names and score patterns given — be specific, not generic.",
  "- Keep a supportive, non-judgmental tone about the student.",
  "- Do not diagnose any medical, psychological, or learning-disability condition — describe academic performance patterns only.",
].join("\n");

function DiagnosticsView({ classes, students, diagnosticReports, onAddReport }) {
  const [classId, setClassId] = useState(classes[0] ? classes[0].id : null);
  const [studentId, setStudentId] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [report, setReport] = useState(null);
  const [reviewed, setReviewed] = useState(false);

  const roster = students.filter((s) => s.classId === classId);
  const student = students.find((s) => s.id === studentId);
  const studentReports = diagnosticReports.filter((r) => r.studentId === studentId);

  useEffect(() => { setStudentId(null); setReport(null); }, [classId]);
  useEffect(() => { setReport(null); setReviewed(false); }, [studentId]);

  const generate = async () => {
    if (!student) return;
    setLoading(true); setError(null);
    const payload = student.history.map((h) => ({ topic: h.topic, score: h.score, date: h.date }));
    const userPrompt = "Student: " + student.name + "\nAssessment history (JSON): " + JSON.stringify(payload);
    try {
      const text = await callClaude(userPrompt, DIAG_SYSTEM_PROMPT);
      const sections = parseSections(text, DIAG_LABELS.map((l) => l + ":"));
      const item = { id: "dr" + Date.now(), studentId: student.id, studentName: student.name, classId, raw: text, sections, createdAt: new Date().toISOString() };
      setReport(item);
      await onAddReport(item);
    } catch (e) {
      setError(e.message || "Something went wrong. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  const chartData = student ? student.history.map((h) => ({ topic: h.topic.length > 14 ? h.topic.slice(0, 13) + "…" : h.topic, score: h.score })) : [];
  const hasSections = report && Object.keys(report.sections).length > 0;

  return (
    <div>
      <SectionHeader eyebrow="Product — The Differentiator" title="Individual Student Diagnostics" description="Select a student to see their history, then generate a live, concept-level report." />

      <div style={{ display: "flex", gap: 10, marginBottom: 20, flexWrap: "wrap" }}>
        {classes.map((c) => <Chip key={c.id} active={classId === c.id} onClick={() => setClassId(c.id)}>{c.name}</Chip>)}
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "270px 1fr", gap: 22, alignItems: "flex-start" }}>
        <Card style={{ padding: 6 }}>
          {roster.length === 0 ? (
            <EmptyState icon={Users} title="No students" description="Add students to this class first." />
          ) : (
            roster.map((s) => {
              const avg = Math.round(s.history.reduce((a, h) => a + h.score, 0) / (s.history.length || 1));
              const bp = scoreBadgeProps(avg);
              const isSel = studentId === s.id;
              return (
                <div key={s.id} onClick={() => setStudentId(s.id)} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "12px 14px", borderRadius: 10, cursor: "pointer", background: isSel ? C.tealPale : "transparent", marginBottom: 2 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                    <div style={{ width: 26, height: 26, borderRadius: "50%", background: C.navy, color: "#fff", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 10.5, fontWeight: 700 }}>
                      {s.name.split(" ").map((n) => n[0]).slice(0, 2).join("")}
                    </div>
                    <span style={{ fontSize: 13, fontWeight: 600, color: C.text }}>{s.name}</span>
                  </div>
                  <Badge color={bp.color} bg={bp.bg}>{avg}%</Badge>
                </div>
              );
            })
          )}
        </Card>

        <div>
          {!student ? (
            <Card style={{ minHeight: 280, display: "flex", alignItems: "center" }}>
              <EmptyState icon={Target} title="Select a student" description="Pick a student from the roster to see their assessment history." />
            </Card>
          ) : (
            <div>
              <Card style={{ padding: 20, marginBottom: 18 }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 14, flexWrap: "wrap", gap: 10 }}>
                  <div>
                    <div style={{ fontWeight: 800, fontSize: 17, color: C.navy }}>{student.name}</div>
                    <div style={{ fontSize: 12.5, color: C.textMuted, marginTop: 2 }}>{student.history.length} assessments on record</div>
                  </div>
                  <Button icon={loading ? undefined : Sparkles} onClick={generate} disabled={loading}>
                    {loading ? <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}><Spinner /> Analyzing…</span> : "Generate Diagnostic Report"}
                  </Button>
                </div>
                <div style={{ height: 190 }}>
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={chartData} margin={{ top: 4, right: 8, left: -18, bottom: 4 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke={C.border} vertical={false} />
                      <XAxis dataKey="topic" tick={{ fontSize: 11, fill: C.textMuted }} />
                      <YAxis domain={[0, 100]} tick={{ fontSize: 11, fill: C.textMuted }} />
                      <Tooltip />
                      <Bar dataKey="score" radius={[6, 6, 0, 0]}>
                        {chartData.map((d, i) => <Cell key={i} fill={d.score < 60 ? C.coral : d.score < 75 ? "#E9C46A" : C.teal} />)}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </Card>

              {error && (
                <div style={{ display: "flex", gap: 8, alignItems: "flex-start", background: C.coralLight, color: C.coral, padding: 12, borderRadius: 9, fontSize: 12.5, marginBottom: 16 }}>
                  <AlertCircle size={15} style={{ flexShrink: 0, marginTop: 1 }} /> {error}
                </div>
              )}

              {report && (
                <Card style={{ padding: 22 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16, flexWrap: "wrap", gap: 10 }}>
                    <div style={{ fontWeight: 800, fontSize: 15, color: C.navy }}>Diagnostic report</div>
                    <label style={{ display: "flex", alignItems: "center", gap: 7, fontSize: 12.5, fontWeight: 600, color: C.textMuted, cursor: "pointer" }}>
                      <input type="checkbox" checked={reviewed} onChange={(e) => setReviewed(e.target.checked)} />
                      Mark as teacher-reviewed
                    </label>
                  </div>
                  {hasSections ? (
                    DIAG_LABELS.map((label) => report.sections[label] && (
                      <div key={label} style={{ marginBottom: 16 }}>
                        <div style={docLabelStyle}>{label.charAt(0) + label.slice(1).toLowerCase()}</div>
                        <div style={docTextStyle}>{report.sections[label]}</div>
                      </div>
                    ))
                  ) : (
                    <div style={docTextStyle}>{report.raw}</div>
                  )}
                  {reviewed && (
                    <div style={{ display: "flex", alignItems: "center", gap: 7, color: C.tealDark, fontSize: 12.5, fontWeight: 700, marginTop: 4 }}>
                      <CheckCircle2 size={15} /> Reviewed and ready to share with the student.
                    </div>
                  )}
                </Card>
              )}

              {studentReports.length > 1 && (
                <div style={{ marginTop: 18 }}>
                  <div style={{ fontSize: 12.5, fontWeight: 700, color: C.textMuted, marginBottom: 8 }}>Previous reports</div>
                  {studentReports.slice(1).map((r) => (
                    <div key={r.id} onClick={() => setReport(r)} style={{ display: "flex", justifyContent: "space-between", padding: "10px 4px", fontSize: 12.5, color: C.textMuted, cursor: "pointer", borderBottom: "1px solid " + C.border }}>
                      <span>Report from {timeAgo(r.createdAt)}</span>
                      <ChevronRight size={13} />
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/* ======================================================================
   Reports view
   ====================================================================== */
function ReportsView({ classes, students, contentLibrary }) {
  const [classId, setClassId] = useState(classes[0] ? classes[0].id : null);
  const cls = classes.find((c) => c.id === classId);
  const roster = students.filter((s) => s.classId === classId);

  const topicAverages = useMemo(() => {
    if (!cls) return [];
    return cls.topics.map((topic) => {
      const scores = roster.map((s) => { const h = s.history.find((x) => x.topic === topic); return h ? h.score : null; }).filter((v) => v != null);
      const avg = scores.length ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length) : 0;
      return { topic: topic.length > 16 ? topic.slice(0, 15) + "…" : topic, avg };
    });
  }, [cls, roster]);

  const classAvg = roster.length ? Math.round(roster.reduce((sum, s) => sum + s.history.reduce((a, h) => a + h.score, 0) / (s.history.length || 1), 0) / roster.length) : 0;
  const needAttention = roster.filter((s) => s.history.some((h) => h.score < 60)).length;

  const typeDist = useMemo(() => {
    const counts = {};
    contentLibrary.forEach((c) => { counts[c.contentType] = (counts[c.contentType] || 0) + 1; });
    return Object.keys(counts).map((name) => ({ name, value: counts[name] }));
  }, [contentLibrary]);
  const PIE_COLORS = [C.teal, C.coral, C.navy, C.purple];

  return (
    <div>
      <SectionHeader eyebrow="Product" title="Activity & Engagement Reports" description="Class-level rollups computed live from your roster and content library." />

      <div style={{ display: "flex", gap: 10, marginBottom: 20, flexWrap: "wrap" }}>
        {classes.map((c) => <Chip key={c.id} active={classId === c.id} onClick={() => setClassId(c.id)}>{c.name}</Chip>)}
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px,1fr))", gap: 16, marginBottom: 24 }}>
        <StatCard icon={GraduationCap} label="Students in class" value={roster.length} color={C.navy} />
        <StatCard icon={TrendingUp} label="Class average" value={classAvg + "%"} color={C.teal} />
        <StatCard icon={AlertCircle} label="Need attention" value={needAttention} color={C.coral} />
        <StatCard icon={FileText} label="Content items (all classes)" value={contentLibrary.length} color={C.purple} />
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "1.4fr 1fr", gap: 20 }}>
        <Card style={{ padding: 20 }}>
          <div style={{ fontWeight: 800, fontSize: 14, color: C.navy, marginBottom: 14 }}>Average score by topic — {cls ? cls.name : ""}</div>
          <div style={{ height: 250 }}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={topicAverages} margin={{ top: 4, right: 8, left: -18, bottom: 4 }}>
                <CartesianGrid strokeDasharray="3 3" stroke={C.border} vertical={false} />
                <XAxis dataKey="topic" tick={{ fontSize: 11, fill: C.textMuted }} />
                <YAxis domain={[0, 100]} tick={{ fontSize: 11, fill: C.textMuted }} />
                <Tooltip />
                <Bar dataKey="avg" radius={[6, 6, 0, 0]}>
                  {topicAverages.map((d, i) => <Cell key={i} fill={d.avg < 60 ? C.coral : d.avg < 75 ? "#E9C46A" : C.teal} />)}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card style={{ padding: 20 }}>
          <div style={{ fontWeight: 800, fontSize: 14, color: C.navy, marginBottom: 14 }}>Content generated by type</div>
          {typeDist.length === 0 ? (
            <EmptyState icon={FileText} title="No content yet" description="Generate content to see this chart fill in." />
          ) : (
            <div style={{ height: 250 }}>
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie data={typeDist} dataKey="value" nameKey="name" innerRadius={52} outerRadius={82} paddingAngle={3}>
                    {typeDist.map((d, i) => <Cell key={i} fill={PIE_COLORS[i % PIE_COLORS.length]} />)}
                  </Pie>
                  <Tooltip />
                  <Legend wrapperStyle={{ fontSize: 11.5 }} />
                </PieChart>
              </ResponsiveContainer>
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}

/* ======================================================================
   App shell — nav rail + top bar
   ====================================================================== */
const NAV_ITEMS = [
  { key: "home", label: "Home", icon: Home },
  { key: "classes", label: "Classes", icon: Users },
  { key: "generator", label: "Generator", icon: Sparkles },
  { key: "chat", label: "AI Chat", icon: MessageSquare },
  { key: "photonotes", label: "Photo Notes", icon: Camera },
  { key: "simulations", label: "Simulations", icon: Box },
  { key: "diagnostics", label: "Diagnostics", icon: Target },
  { key: "reports", label: "Reports", icon: BarChart3 },
];

function NavRail({ active, onChange }) {
  return (
    <div style={{ width: 84, background: C.navy, display: "flex", flexDirection: "column", alignItems: "center", padding: "18px 0", flexShrink: 0 }}>
      <div style={{ width: 42, height: 42, borderRadius: 12, background: C.teal, display: "flex", alignItems: "center", justifyContent: "center", fontWeight: 800, color: "#fff", fontSize: 15, marginBottom: 28, fontFamily: FONT }}>TG</div>
      <div style={{ display: "flex", flexDirection: "column", gap: 4, width: "100%" }}>
        {NAV_ITEMS.map((item) => {
          const isActive = active === item.key;
          const Icon = item.icon;
          return (
            <button key={item.key} className="tg-nav-btn" onClick={() => onChange(item.key)}
              style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 5, padding: "10px 4px", margin: "0 10px", borderRadius: 12, border: "none", background: isActive ? "rgba(255,255,255,0.12)" : "transparent", borderLeft: isActive ? "3px solid " + C.coral : "3px solid transparent", fontFamily: FONT }}>
              <Icon size={19} color={isActive ? "#fff" : "#9FB6C9"} />
              <span style={{ fontSize: 10, fontWeight: 700, color: isActive ? "#fff" : "#8CA3B8" }}>{item.label}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

function TopBar({ title, authEmail, onSignOut }) {
  const initials = TEACHER_NAME.split(" ").map((n) => n[0]).join("");
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef(null);

  useEffect(() => {
    if (!menuOpen) return undefined;
    function onDocClick(e) {
      if (menuRef.current && !menuRef.current.contains(e.target)) setMenuOpen(false);
    }
    window.addEventListener("mousedown", onDocClick);
    return () => window.removeEventListener("mousedown", onDocClick);
  }, [menuOpen]);

  return (
    <div style={{ height: 64, background: "#fff", borderBottom: "1px solid " + C.border, display: "flex", alignItems: "center", justifyContent: "space-between", padding: "0 26px", flexShrink: 0, gap: 16 }}>
      <div style={{ fontWeight: 800, color: C.navy, fontSize: 16 }}>{title}</div>
      <div style={{ display: "flex", alignItems: "center", gap: 18 }}>
        <div style={{ position: "relative", display: window.innerWidth < 640 ? "none" : "block" }}>
          <Search size={15} color={C.textFaint} style={{ position: "absolute", left: 11, top: 9 }} />
          <input placeholder="Search Teacher Guide" style={{ ...inputStyle, width: 200, padding: "8px 12px 8px 32px", background: C.bg, border: "1px solid " + C.border }} readOnly />
        </div>
        <div style={{ position: "relative" }}>
          <Bell size={18} color={C.textMuted} />
          <span style={{ position: "absolute", top: -2, right: -2, width: 7, height: 7, borderRadius: "50%", background: C.coral }} />
        </div>
        <div style={{ position: "relative" }} ref={menuRef}>
          <button onClick={() => setMenuOpen((v) => !v)} style={{ width: 34, height: 34, borderRadius: "50%", background: C.teal, border: "none", display: "flex", alignItems: "center", justifyContent: "center", color: "#fff", fontWeight: 700, fontSize: 12.5, flexShrink: 0, cursor: "pointer" }}>
            {initials}
          </button>
          {menuOpen && (
            <div className="tg-fade" style={{ position: "absolute", top: 42, right: 0, width: 230, background: "#fff", border: "1px solid " + C.border, borderRadius: 12, boxShadow: "0 10px 30px rgba(20,30,45,0.15)", padding: 10, zIndex: 30 }}>
              <div style={{ padding: "8px 10px", borderBottom: "1px solid " + C.border, marginBottom: 6 }}>
                <div style={{ fontSize: 13, fontWeight: 700, color: C.navy }}>{TEACHER_NAME}</div>
                <div style={{ fontSize: 11.5, color: C.textMuted, marginTop: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{authEmail || "demo@teacherguide.app"}</div>
              </div>
              <button onClick={() => { setMenuOpen(false); onSignOut(); }} style={{ width: "100%", textAlign: "left", padding: "8px 10px", borderRadius: 8, border: "none", background: "none", fontSize: 13, fontWeight: 600, color: C.coral, cursor: "pointer", fontFamily: FONT }}>
                Sign out
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/* ======================================================================
   Landing screen (marketing intro) + Sign-in screen
   ====================================================================== */
const FEATURE_PILLARS = [
  [Sparkles, "Content Generation", "Tests, homework & worksheets, drafted live"],
  [Box, "3D Simulations", "Physics, chemistry, biology & geography"],
  [Target, "Individual Diagnostics", "Concept-level gaps, per student"],
  [BarChart3, "Activity Reports", "Class performance, at a glance"],
];

function BrandMark({ size = 36, radius = 10 }) {
  return (
    <div style={{ width: size, height: size, borderRadius: radius, background: C.teal, display: "flex", alignItems: "center", justifyContent: "center", fontWeight: 800, color: "#fff", fontSize: size * 0.4, flexShrink: 0 }}>
      TG
    </div>
  );
}

function HeroBackdrop() {
  return (
    <>
      <div style={{ position: "absolute", top: -160, right: -120, width: 420, height: 420, borderRadius: "50%", background: C.tealDark, opacity: 0.35, pointerEvents: "none" }} />
      <div style={{ position: "absolute", bottom: -150, left: -110, width: 360, height: 360, borderRadius: "50%", background: C.coral, opacity: 0.16, pointerEvents: "none" }} />
      <div style={{ position: "absolute", top: 210, right: 90, width: 170, height: 170, borderRadius: "50%", background: C.coral, opacity: 0.13, pointerEvents: "none" }} />
    </>
  );
}

function LandingScreen({ onSignIn }) {
  return (
    <div style={{ minHeight: 680, height: "100%", borderRadius: 16, overflow: "hidden", position: "relative", background: C.navy, fontFamily: FONT, display: "flex", flexDirection: "column" }}>
      <GlobalStyle />
      <HeroBackdrop />

      <div style={{ position: "relative", display: "flex", alignItems: "center", justifyContent: "space-between", padding: "26px 40px" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <BrandMark />
          <span style={{ fontWeight: 800, color: "#fff", fontSize: 15, letterSpacing: 0.3 }}>Teacher Guide</span>
        </div>
        <Button onClick={onSignIn} variant="primary" style={{ padding: "9px 20px" }}>Sign In</Button>
      </div>

      <div style={{ position: "relative", flex: 1, display: "flex", flexDirection: "column", justifyContent: "center", padding: "10px 44px 30px", maxWidth: 760 }}>
        <div style={{ fontSize: 12.5, fontWeight: 700, color: "#7FD9CC", letterSpacing: 2, marginBottom: 14 }}>AI FOR EVERY CLASSROOM, EVERY STUDENT</div>
        <h1 style={{ fontSize: 44, fontWeight: 800, color: "#fff", margin: 0, lineHeight: 1.1 }}>
          One platform for<br />everything teaching needs.
        </h1>
        <p style={{ fontSize: 16, color: "#CBD8E3", lineHeight: 1.55, margin: "18px 0 28px", maxWidth: 560 }}>
          Teacher Guide plans the lesson, runs the simulation, and tells you exactly which student needs what — generated live, in one connected workspace.
        </p>
        <div>
          <Button onClick={onSignIn} variant="primary" icon={ArrowRight} style={{ padding: "13px 26px", fontSize: 15 }}>
            Sign In to Get Started
          </Button>
        </div>
      </div>

      <div style={{ position: "relative", display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))", gap: 14, padding: "0 40px 40px" }}>
        {FEATURE_PILLARS.map((f, i) => {
          const Icon = f[0];
          return (
            <div key={i} style={{ background: "rgba(255,255,255,0.06)", border: "1px solid rgba(255,255,255,0.12)", borderRadius: 14, padding: 16 }}>
              <Icon size={20} color="#7FD9CC" />
              <div style={{ fontWeight: 700, fontSize: 13.5, color: "#fff", marginTop: 10 }}>{f[1]}</div>
              <div style={{ fontSize: 12, color: "#9FB6C9", marginTop: 4, lineHeight: 1.4 }}>{f[2]}</div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function SignInScreen({ onBack, onSuccess }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(false);

  const submit = async () => {
    if (loading) return;
    if (!email.trim() || !email.includes("@")) { setError("Enter a valid email address."); return; }
    if (!password.trim()) { setError("Enter a password."); return; }
    setError(null);
    setLoading(true);
    await new Promise((resolve) => setTimeout(resolve, 500));
    onSuccess(email.trim());
  };

  const handleKeyDown = (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      submit();
    }
  };

  return (
    <div style={{ minHeight: 680, height: "100%", borderRadius: 16, overflow: "hidden", position: "relative", background: C.navy, fontFamily: FONT, display: "flex", alignItems: "center", justifyContent: "center", padding: 24 }}>
      <GlobalStyle />
      <HeroBackdrop />
      <Card className="tg-fade" style={{ position: "relative", width: 380, maxWidth: "100%", padding: 32, border: "none" }}>
        <button onClick={onBack} style={{ display: "flex", alignItems: "center", gap: 6, background: "none", border: "none", color: C.textMuted, fontSize: 12.5, fontWeight: 600, padding: 0, marginBottom: 18, cursor: "pointer", fontFamily: FONT }}>
          <ArrowLeft size={14} /> Back
        </button>
        <BrandMark size={40} radius={11} />
        <h2 style={{ fontSize: 20, fontWeight: 800, color: C.navy, margin: "16px 0 6px" }}>Sign in to Teacher Guide</h2>
        <p style={{ fontSize: 13, color: C.textMuted, margin: "0 0 22px", lineHeight: 1.5 }}>
          Demo prototype — enter any email and password to continue into the sample teacher account.
        </p>
        <div>
          <Field label="Email">
            <TextInput type="email" value={email} onChange={(e) => setEmail(e.target.value)} onKeyDown={handleKeyDown} placeholder="you@school.edu" autoFocus />
          </Field>
          <Field label="Password">
            <TextInput type="password" value={password} onChange={(e) => setPassword(e.target.value)} onKeyDown={handleKeyDown} placeholder="••••••••" />
          </Field>
          {error && (
            <div style={{ display: "flex", gap: 8, alignItems: "flex-start", background: C.coralLight, color: C.coral, padding: 10, borderRadius: 9, fontSize: 12.5, marginBottom: 14 }}>
              <AlertCircle size={15} style={{ flexShrink: 0, marginTop: 1 }} /> {error}
            </div>
          )}
          <Button type="button" onClick={submit} disabled={loading} style={{ width: "100%" }}>
            {loading ? <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}><Spinner /> Signing in…</span> : "Sign In"}
          </Button>
        </div>
      </Card>
    </div>
  );
}

/* ======================================================================
   Workspace (the signed-in app: nav rail + top bar + views)
   ====================================================================== */
function Workspace({ authEmail, onSignOut }) {
  const [active, setActive] = useState("home");
  const [loading, setLoading] = useState(true);
  const [classes, setClasses] = useState([]);
  const [students, setStudents] = useState([]);
  const [contentLibrary, setContentLibrary] = useState([]);
  const [diagnosticReports, setDiagnosticReports] = useState([]);
  const [photoNotes, setPhotoNotes] = useState([]);

  useEffect(() => {
    let mounted = true;
    (async () => {
      let cls = await loadJSON("tg-classes", null);
      let stu = await loadJSON("tg-students", null);
      if (!cls || !cls.length) {
        cls = seedClasses();
        stu = seedStudents(cls);
        saveJSON("tg-classes", cls);
        saveJSON("tg-students", stu);
      }
      if (!stu || !stu.length) stu = seedStudents(cls);
      const lib = await loadJSON("tg-content-library", []);
      const reports = await loadJSON("tg-diagnostic-reports", []);
      const notes = await loadJSON("tg-photo-notes", []);
      if (!mounted) return;
      setClasses(cls);
      setStudents(stu);
      setContentLibrary(lib);
      setDiagnosticReports(reports);
      setPhotoNotes(notes);
      setLoading(false);
    })();
    return () => { mounted = false; };
  }, []);

  const addClass = (cls) => {
    const next = [...classes, cls];
    setClasses(next);
    saveJSON("tg-classes", next);
  };
  const addStudent = (student) => {
    const next = [...students, student];
    setStudents(next);
    saveJSON("tg-students", next);
  };
  const addContent = (item) => {
    const next = [item, ...contentLibrary].slice(0, 60);
    setContentLibrary(next);
    saveJSON("tg-content-library", next);
  };
  const removeContent = (id) => {
    const next = contentLibrary.filter((c) => c.id !== id);
    setContentLibrary(next);
    saveJSON("tg-content-library", next);
  };
  const addReport = (report) => {
    const next = [report, ...diagnosticReports].slice(0, 60);
    setDiagnosticReports(next);
    saveJSON("tg-diagnostic-reports", next);
  };
  const addPhotoNote = (item) => {
    const next = [item, ...photoNotes].slice(0, 30);
    setPhotoNotes(next);
    saveJSON("tg-photo-notes", next);
  };

  const titleMap = { home: "Home", classes: "Classes", generator: "Content Generator", chat: "AI Chat", photonotes: "Photo Notes", simulations: "3D Simulations", diagnostics: "Student Diagnostics", reports: "Activity & Reports" };

  if (loading) {
    return (
      <div style={{ height: "100%", minHeight: 600, display: "flex", alignItems: "center", justifyContent: "center", fontFamily: FONT, background: C.bg, borderRadius: 16 }}>
        <GlobalStyle />
        <div style={{ textAlign: "center", color: C.textMuted }}>
          <Spinner size={26} color={C.teal} />
          <div style={{ marginTop: 10, fontSize: 13, fontWeight: 600 }}>Loading Teacher Guide…</div>
        </div>
      </div>
    );
  }

  return (
    <div style={{ display: "flex", height: "100%", minHeight: 680, background: C.bg, fontFamily: FONT, borderRadius: 16, overflow: "hidden", border: "1px solid " + C.border }}>
      <GlobalStyle />
      <NavRail active={active} onChange={setActive} />
      <div style={{ flex: 1, display: "flex", flexDirection: "column", minWidth: 0 }}>
        <TopBar title={titleMap[active]} authEmail={authEmail} onSignOut={onSignOut} />
        <div key={active} className="tg-scroll tg-fade" style={{ flex: 1, overflowY: "auto", padding: "26px 30px 60px" }}>
          {active === "home" && <HomeView classes={classes} students={students} contentLibrary={contentLibrary} diagnosticReports={diagnosticReports} photoNotes={photoNotes} onNavigate={setActive} />}
          {active === "classes" && <ClassesView classes={classes} students={students} onAddClass={addClass} onAddStudent={addStudent} />}
          {active === "generator" && <GeneratorView contentLibrary={contentLibrary} onAdd={addContent} onRemove={removeContent} />}
          {active === "chat" && <ChatView />}
          {active === "photonotes" && <PhotoNotesView history={photoNotes} onAdd={addPhotoNote} />}
          {active === "simulations" && <SimulationsView />}
          {active === "diagnostics" && <DiagnosticsView classes={classes} students={students} diagnosticReports={diagnosticReports} onAddReport={addReport} />}
          {active === "reports" && <ReportsView classes={classes} students={students} contentLibrary={contentLibrary} diagnosticReports={diagnosticReports} />}
        </div>
      </div>
    </div>
  );
}

/* ======================================================================
   Top-level app: landing intro → sign in → workspace
   ====================================================================== */
export default function TeacherGuideApp() {
  const [stage, setStage] = useState("checking"); // checking | landing | signin | app
  const [authEmail, setAuthEmail] = useState(null);

  useEffect(() => {
    let mounted = true;
    (async () => {
      const auth = await loadJSON("tg-auth", null);
      if (!mounted) return;
      if (auth && auth.email) {
        setAuthEmail(auth.email);
        setStage("app");
      } else {
        setStage("landing");
      }
    })();
    return () => { mounted = false; };
  }, []);

  const handleSignInSuccess = (email) => {
    setAuthEmail(email);
    setStage("app");
    saveJSON("tg-auth", { email, signedInAt: new Date().toISOString() });
  };
  const handleSignOut = () => {
    setAuthEmail(null);
    setStage("landing");
    deleteKey("tg-auth");
  };

  if (stage === "checking") {
    return (
      <div style={{ minHeight: 680, height: "100%", borderRadius: 16, background: C.navy, display: "flex", alignItems: "center", justifyContent: "center", fontFamily: FONT }}>
        <GlobalStyle />
        <Spinner size={24} color="#7FD9CC" />
      </div>
    );
  }
  if (stage === "landing") return <LandingScreen onSignIn={() => setStage("signin")} />;
  if (stage === "signin") return <SignInScreen onBack={() => setStage("landing")} onSuccess={handleSignInSuccess} />;
  return <Workspace authEmail={authEmail} onSignOut={handleSignOut} />;
}
