import { initializeApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import { getAuth, RecaptchaVerifier, signInWithPhoneNumber, onAuthStateChanged, signOut } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import { getFirestore, doc, setDoc, updateDoc, collection, query, where, getDocs, addDoc, orderBy, onSnapshot, serverTimestamp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";

const firebaseConfig = {
  apiKey: "AIzaSyD6U42HJ5xGx4QzHNxT0rfJVnELCDnL634",
  authDomain: "mitrachat-9e7b5.firebaseapp.com",
  projectId: "mitrachat-9e7b5",
  storageBucket: "mitrachat-9e7b5.firebasestorage.app",
  messagingSenderId: "774237610365",
  appId: "1:774237610365:web:24949cb37687ec296a2c14"
};

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);
const $ = id => document.getElementById(id);

let confirmation, unsubscribe, unsubTyping, typingTimer, currentChatId, friendUid, me;

window.rv = new RecaptchaVerifier(auth, "recaptcha", { size: "invisible" });

function show(which) {
  ["loginBox", "homeBox", "chatBox"].forEach(id => {
    $(id).style.display = id === which ? (id === "chatBox" ? "flex" : "block") : "none";
  });
}

/* ---------- Login ---------- */
$("sendBtn").onclick = async () => {
  try {
    $("msg").textContent = "Sending OTP...";
    confirmation = await signInWithPhoneNumber(auth, $("phone").value.trim(), window.rv);
    $("otp").style.display = "block";
    $("verifyBtn").style.display = "block";
    $("msg").textContent = "Enter the OTP";
  } catch (e) { $("msg").textContent = "Error: " + e.message; }
};

$("verifyBtn").onclick = async () => {
  try {
    const r = await confirmation.confirm($("otp").value.trim());
    await setDoc(doc(db, "users", r.user.uid), { phone: r.user.phoneNumber, uid: r.user.uid });
  } catch (e) { $("msg").textContent = "Wrong OTP: " + e.message; }
};

$("logoutBtn").onclick = () => signOut(auth);

onAuthStateChanged(auth, user => {
  me = user;
  if (user) {
    $("myNum").textContent = user.phoneNumber;
    show("homeBox");
  } else {
    show("loginBox");
  }
});

/* ---------- Chat ---------- */
const chatDoc = () => doc(db, "chats", currentChatId);

function setTyping(flag) {
  setDoc(chatDoc(), { ["typing_" + me.uid]: flag }, { merge: true }).catch(() => {});
}

function openChat(friend) {
  $("homeMsg").textContent = "";
  friendUid = friend.uid;
  currentChatId = [me.uid, friend.uid].sort().join("_");
  $("chatWith").textContent = friend.phone;
  $("typing").textContent = "";
  $("messages").innerHTML = "";
  show("chatBox");

  const q = query(collection(db, "chats", currentChatId, "messages"), orderBy("createdAt"));
  unsubscribe = onSnapshot(q, snap => {
    $("messages").innerHTML = "";
    snap.forEach(d => {
      const m = d.data();
      const mine = m.from === me.uid;
      if (!mine && m.status !== "seen") updateDoc(d.ref, { status: "seen" });

      const div = document.createElement("div");
      div.className = "msg " + (mine ? "me" : "them");

      const text = document.createElement("span");
      text.textContent = m.text;
      div.appendChild(text);

      const meta = document.createElement("small");
      meta.className = "meta";
      const time = m.createdAt
        ? m.createdAt.toDate().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
        : "";
      meta.textContent = time + (mine ? " " : "");
      if (mine) {
        const tick = document.createElement("span");
        tick.className = "tick" + (m.status === "seen" ? " seen" : "");
        tick.textContent = m.status === "seen" ? "✓✓" : "✓";
        meta.appendChild(tick);
      }
      div.appendChild(meta);
      $("messages").appendChild(div);
    });
    $("messages").scrollTop = $("messages").scrollHeight;
  });

  unsubTyping = onSnapshot(chatDoc(), s => {
    const data = s.data() || {};
    $("typing").textContent = data["typing_" + friendUid] ? "typing..." : "";
  });
}

$("msgInput").oninput = () => {
  setTyping(true);
  clearTimeout(typingTimer);
  typingTimer = setTimeout(() => setTyping(false), 2000);
};

$("msgSend").onclick = async () => {
  const text = $("msgInput").value.trim();
  if (!text) return;
  $("msgInput").value = "";
  clearTimeout(typingTimer);
  setTyping(false);
  await addDoc(collection(db, "chats", currentChatId, "messages"), {
    text, from: me.uid, status: "sent", createdAt: serverTimestamp()
  });
};

$("backBtn").onclick = () => {
  if (unsubscribe) unsubscribe();
  if (unsubTyping) unsubTyping();
  setTyping(false);
  show("homeBox");
};

/* ---------- Invite ---------- */
const inviteText = () =>
  "Hey! Join me on MitraChat, a simple chat app. Open this link: " + location.href.split("#")[0];

async function shareInvite() {
  if (navigator.share) {
    try { await navigator.share({ title: "MitraChat", text: inviteText() }); } catch (e) {}
  } else {
    try {
      await navigator.clipboard.writeText(inviteText());
      $("homeMsg").textContent = "Invite link copied. Paste it in any app.";
    } catch (e) {
      $("homeMsg").textContent = "Could not share. Copy this link: " + location.href;
    }
  }
}
$("inviteBtn").onclick = shareInvite;

function inviteBySms(number) {
  location.href = "sms:" + number + "?body=" + encodeURIComponent(inviteText());
}

/* ---------- Contacts ---------- */
function normalize(n) {
  let x = n.replace(/[^\d+]/g, "");
  if (x.startsWith("+")) return x;
  if (x.startsWith("00")) return "+" + x.slice(2);
  if (x.startsWith("0")) x = x.slice(1);
  if (x.length === 10) return "+91" + x;
  if (x.length === 12 && x.startsWith("91")) return "+" + x;
  return null;
}

function addRow(parent, name, phone, onTap, inviteNumber) {
  const row = document.createElement("div");
  row.className = "contact";
  row.innerHTML = '<div class="avatar">👤</div><div class="info"><b></b><small></small></div>';
  row.querySelector("b").textContent = name;
  row.querySelector("small").textContent = phone;
  if (inviteNumber) {
    const btn = document.createElement("button");
    btn.className = "inv";
    btn.textContent = "Invite";
    btn.onclick = () => inviteBySms(inviteNumber);
    row.appendChild(btn);
  } else {
    row.onclick = onTap;
  }
  parent.appendChild(row);
}

$("contactsBtn").onclick = async () => {
  const list = $("contactList");
  if (!("contacts" in navigator) || !("ContactsManager" in window)) {
    $("homeMsg").textContent = "Contacts are not supported here. Open the app in Chrome on Android.";
    return;
  }
  try {
    const picked = await navigator.contacts.select(["name", "tel"], { multiple: true });
    if (!picked.length) return;

    const names = {};
    picked.forEach(c => (c.tel || []).forEach(t => {
      const n = normalize(t);
      if (n && n !== me.phoneNumber) names[n] = (c.name && c.name[0]) || n;
    }));

    const numbers = Object.keys(names);
    $("homeMsg").textContent = "Checking contacts...";
    list.innerHTML = "";
    const onApp = new Set();
    const members = [];

    for (let i = 0; i < numbers.length; i += 10) {
      const chunk = numbers.slice(i, i + 10);
      const snap = await getDocs(query(collection(db, "users"), where("phone", "in", chunk)));
      snap.forEach(d => { const u = d.data(); onApp.add(u.phone); members.push(u); });
    }

    if (members.length) {
      const h = document.createElement("div");
      h.className = "section";
      h.textContent = "On MitraChat";
      list.appendChild(h);
      members.forEach(u => addRow(list, names[u.phone], u.phone, () => openChat(u)));
    }

    const others = numbers.filter(n => !onApp.has(n));
    if (others.length) {
      const h = document.createElement("div");
      h.className = "section";
      h.textContent = "Invite to MitraChat";
      list.appendChild(h);
      others.forEach(n => addRow(list, names[n], n, null, n));
    }

    $("homeMsg").textContent = members.length + " friend(s) on MitraChat";
  } catch (e) {
    $("homeMsg").textContent = "Error: " + e.message;
  }
};
