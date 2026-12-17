
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";

import {
  getAuth, RecaptchaVerifier, signInWithPhoneNumber,
  onAuthStateChanged, signOut
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";

import {
  getFirestore, doc, setDoc, getDoc, updateDoc, deleteDoc,
  arrayUnion, collection, query, where, getDocs, addDoc,
  orderBy, onSnapshot, serverTimestamp, Timestamp
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";

import {
  getStorage, ref, uploadBytes, getDownloadURL
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-storage.js";


/* FIREBASE */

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
const storage = getStorage(app);

const $ = id => document.getElementById(id);


/* STATE */

let me = null;
let myProfile = {};
let confirmation = null;
let recaptchaVerifier = null;

let currentChatId = null;
let friendUid = null;
let currentChatType = "private";
let currentChatMembers = [];

let unsubscribe = null;
let unsubTyping = null;
let unsubPresence = null;
let unsubChats = null;
let unsubStatuses = null;

let recentPresenceUnsubs = [];
let statusTimer = null;
let presenceTimer = null;
let typingTimer = null;

let statusCache = [];
let replyToMessage = null;
let contactsPickerBusy = false;
let currentSection = "Chats";
let mediaRecorder = null;
let audioChunks = [];
let recordingStream = null;


/* HELPERS */

function show(which) {
  ["loginBox", "homeBox", "chatBox", "profileBox"].forEach(id => {
    const el = $(id);
    if (el) el.style.display = id === which
      ? (id === "chatBox" ? "flex" : "block")
      : "none";
  });
}

function showHomeMessage(message) {
  if ($("homeMsg")) $("homeMsg").textContent = message;
}

function validPhotoURL(value) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" ? url.href : "";
  } catch {
    return "";
  }
}

function formatTime(timestamp) {
  if (!timestamp?.toDate) return "";
  return timestamp.toDate().toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit"
  });
}

function createAvatar(photoURL, fallback = "👤") {
  const avatar = document.createElement("div");
  avatar.className = "avatar";

  const url = validPhotoURL(photoURL);

  if (!url) {
    avatar.textContent = fallback;
    return avatar;
  }

  const img = document.createElement("img");
  img.src = url;
  img.alt = "Profile photo";
  img.style.cssText = "width:100%;height:100%;object-fit:cover;border-radius:50%;";
  img.onerror = () => avatar.textContent = fallback;
  avatar.appendChild(img);

  return avatar;
}

function updateHomeAvatar(photoURL) {
  const el = $("homeAvatar");
  if (!el) return;

  const url = validPhotoURL(photoURL);
  el.innerHTML = "";

  if (!url) {
    el.textContent = "👤";
    return;
  }

  const img = document.createElement("img");
  img.src = url;
  img.alt = "My profile";
  img.style.cssText = "width:100%;height:100%;object-fit:cover;border-radius:50%;";
  img.onerror = () => el.textContent = "👤";
  el.appendChild(img);
}

function chatDoc() {
  return doc(db, "chats", currentChatId);
}

function messageCollection(chatId = currentChatId) {
  return collection(db, "chats", chatId, "messages");
}

function stopChatListeners() {
  [unsubscribe, unsubTyping, unsubPresence].forEach(fn => {
    if (fn) fn();
  });

  unsubscribe = unsubTyping = unsubPresence = null;
}

function stopRecentPresenceListeners() {
  recentPresenceUnsubs.forEach(fn => {
    try { fn(); } catch {}
  });
  recentPresenceUnsubs = [];
}

function stopRecentChatsListener() {
  if (unsubChats) unsubChats();
  unsubChats = null;
  stopRecentPresenceListeners();
}

function stopStatusListener() {
  if (unsubStatuses) unsubStatuses();
  unsubStatuses = null;

  if (statusTimer) clearInterval(statusTimer);
  statusTimer = null;
  statusCache = [];
}


/* PRESENCE */

async function updateMyPresence(online) {
  if (!me) return;

  try {
    await setDoc(doc(db, "users", me.uid), online
      ? { online: true, lastActive: serverTimestamp() }
      : { online: false, lastSeen: serverTimestamp() },
      { merge: true }
    );
  } catch (error) {
    console.error("Presence:", error);
  }
}

function startPresence() {
  if (presenceTimer) clearInterval(presenceTimer);
  updateMyPresence(true);
  presenceTimer = setInterval(() => updateMyPresence(true), 30000);
}

function stopPresence() {
  if (presenceTimer) clearInterval(presenceTimer);
  presenceTimer = null;
  updateMyPresence(false);
}

window.addEventListener("pagehide", () => {
  if (me) updateMyPresence(false);
});


/* NOTIFICATIONS */

async function enableNotifications() {
  if (!("Notification" in window)) {
    alert("Is browser mein notifications supported nahi hain.");
    return;
  }

  if (Notification.permission === "granted") {
    alert("Notifications already enabled hain.");
    return;
  }

  if (Notification.permission === "denied") {
    alert("Browser settings mein MitraChat notifications allow karo.");
    return;
  }

  const permission = await Notification.requestPermission();

  alert(permission === "granted"
    ? "Notifications enabled!"
    : "Notification permission nahi mili."
  );
}

function notifyNewMessage(message, senderName) {
  if (!("Notification" in window)) return;
  if (Notification.permission !== "granted") return;
  if (document.visibilityState === "visible" &&
      currentChatId === message.chatId) return;

  const body = message.type === "audio"
    ? "🎤 Voice message"
    : (message.text || "New message");

  try {
    new Notification(senderName || "MitraChat", {
      body,
      icon: "./icon-192.png",
      tag: message.chatId
    });
  } catch (error) {
    console.error("Notification:", error);
  }
}


/* PRIVACY */

function privacyValue(key) {
  return myProfile.privacy?.[key] || "everyone";
}

function canSeePrivacy(profile, key) {
  const setting = profile.privacy?.[key] || "everyone";

  if (setting === "everyone") return true;
  if (setting === "nobody") return false;

  // Contacts setting: signed-in MitraChat users only.
  return !!me;
}

function setupPrivacySettings() {
  if (!$("about") || $("privacySettings")) return;

  const box = document.createElement("div");
  box.id = "privacySettings";
  box.style.cssText = "margin:20px 0;padding:15px;border:1px solid #e5eaf2;border-radius:14px;";

  box.innerHTML = `
    <h3 style="margin:0 0 12px;">Privacy Settings</h3>

    <label style="display:block;margin-bottom:7px;">Last Seen</label>
    <select id="privacyLastSeen" style="width:100%;padding:12px;border:1px solid #dce5f2;border-radius:10px;margin-bottom:14px;">
      <option value="everyone">Everyone</option>
      <option value="contacts">Contacts</option>
      <option value="nobody">Nobody</option>
    </select>

    <label style="display:block;margin-bottom:7px;">Profile Photo</label>
    <select id="privacyPhoto" style="width:100%;padding:12px;border:1px solid #dce5f2;border-radius:10px;">
      <option value="everyone">Everyone</option>
      <option value="contacts">Contacts</option>
      <option value="nobody">Nobody</option>
    </select>
    <small style="display:block;color:#8490a2;margin-top:10px;">
      Privacy settings control what MitraChat displays. Firestore Security Rules must also protect private data.
    </small>
  `;

  $("about").insertAdjacentElement("afterend", box);
}


/* RECAPTCHA + OTP */

function getRecaptcha() {
  if (!recaptchaVerifier) {
    recaptchaVerifier = new RecaptchaVerifier(auth, "recaptcha", {
      size: "invisible"
    });
  }
  return recaptchaVerifier;
}

function resetRecaptcha() {
  if (recaptchaVerifier) {
    try { recaptchaVerifier.clear(); } catch {}
    recaptchaVerifier = null;
  }
}

if ($("sendBtn")) {
  $("sendBtn").onclick = async () => {
    const phone = $("phone").value.trim();

    if (!/^\+[1-9]\d{7,14}$/.test(phone)) {
      $("msg").textContent = "Country code ke saath number likho. Example: +919876543210";
      return;
    }

    try {
      $("sendBtn").disabled = true;
      $("msg").textContent = "Sending OTP...";

      confirmation = await signInWithPhoneNumber(auth, phone, getRecaptcha());

      $("otp").style.display = "block";
      $("verifyBtn").style.display = "block";
      $("msg").textContent = "OTP sent successfully.";

    } catch (error) {
      console.error(error);
      $("msg").textContent = "OTP error: " + error.message;
      resetRecaptcha();
    } finally {
      $("sendBtn").disabled = false;
    }
  };
}

if ($("verifyBtn")) {
  $("verifyBtn").onclick = async () => {
    if (!confirmation) {
      $("msg").textContent = "Please request OTP first.";
      return;
    }

    const otp = $("otp").value.trim();

    if (!/^\d{6}$/.test(otp)) {
      $("msg").textContent = "6-digit OTP enter karo.";
      return;
    }

    try {
      $("verifyBtn").disabled = true;
      $("msg").textContent = "Verifying...";
      await confirmation.confirm(otp);
    } catch (error) {
      console.error(error);
      $("msg").textContent = "OTP error: " + error.message;
    } finally {
      $("verifyBtn").disabled = false;
    }
  };
}


/* AUTH */

onAuthStateChanged(auth, async user => {
  me = user;

  if (!user) {
    stopPresence();
    stopChatListeners();
    stopStatusListener();
    stopRecentChatsListener();

    currentChatId = null;
    friendUid = null;
    myProfile = {};
    show("loginBox");
    return;
  }

  startPresence();
  show("homeBox");

  if ($("myNum")) $("myNum").textContent = user.phoneNumber || "";

  try {
    const userRef = doc(db, "users", user.uid);

    await setDoc(userRef, {
      uid: user.uid,
      phone: user.phoneNumber || ""
    }, { merge: true });

    const snap = await getDoc(userRef);
    myProfile = snap.data() || {};

    if ($("homeName")) {
      $("homeName").textContent = myProfile.displayName || "Welcome back!";
    }

    if ($("displayName")) $("displayName").value = myProfile.displayName || "";
    if ($("about")) $("about").value = myProfile.about || "";
    if ($("profilePhone")) $("profilePhone").textContent = user.phoneNumber || "";

    updateHomeAvatar(myProfile.photoURL || "");
  } catch (error) {
    console.error(error);
    showHomeMessage("Profile loading error: " + error.message);
  }

  renderSection("Chats");
});


/* MESSAGE ACTIONS */

async function copyMessage(text) {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
    } else {
      const area = document.createElement("textarea");
      area.value = text;
      document.body.appendChild(area);
      area.select();
      document.execCommand("copy");
      area.remove();
    }
    alert("Message copied!");
  } catch {
    alert("Copy failed.");
  }
}

function setReply(messageId, message) {
  replyToMessage = {
    id: messageId,
    text: message.text || (message.type === "audio" ? "Voice message" : "")
  };

  $("msgInput").placeholder = "Replying: " + replyToMessage.text;
  $("msgInput").focus();

  let preview = $("replyPreview");

  if (!preview) {
    preview = document.createElement("div");
    preview.id = "replyPreview";
    preview.style.cssText = "padding:8px 12px;background:#eaf1ff;border-left:3px solid #246bfe;font-size:13px;";
    $("msgInput").parentElement.insertBefore(preview, $("msgInput"));
  }

  preview.textContent = "↪ Replying to: " + replyToMessage.text;

  const close = document.createElement("button");
  close.textContent = " ✕";
  close.style.cssText = "border:0;background:none;color:#246bfe;";
  close.onclick = cancelReply;
  preview.appendChild(close);
}

function cancelReply() {
  replyToMessage = null;
  if ($("msgInput")) $("msgInput").placeholder = "Type a message...";
  $("replyPreview")?.remove();
}

async function deleteMessage(messageId, message, everyone = false) {
  const messageRef = doc(db, "chats", currentChatId, "messages", messageId);

  if (everyone) {
    if (message.from !== me.uid) {
      alert("Sirf apna message sabke liye delete kar sakte ho.");
      return;
    }
    await deleteDoc(messageRef);
  } else {
    await updateDoc(messageRef, { hiddenFor: arrayUnion(me.uid) });
  }
}

async function showMessageActions(messageId, message) {
  const choice = prompt(
    "Message Options:\n\n" +
    "1. Reply\n2. Copy\n3. Delete for me\n4. Delete for everyone\n5. Forward"
  );

  if (!choice) return;

  try {
    if (choice === "1") setReply(messageId, message);
    if (choice === "2") await copyMessage(message.text || "");
    if (choice === "3") await deleteMessage(messageId, message, false);
    if (choice === "4") await deleteMessage(messageId, message, true);
    if (choice === "5") await forwardMessage(message);
  } catch (error) {
    console.error(error);
    alert("Action failed: " + error.message);
  }
}


/* FORWARD */

async function forwardMessage(message) {
  const snapshot = await getDocs(query(
    collection(db, "chats"),
    where("participants", "array-contains", me.uid)
  ));

  const available = snapshot.docs
    .filter(d => d.id !== currentChatId)
    .map(d => {
      const data = d.data();
      const other = data.participants?.find(uid => uid !== me.uid);

      return {
        id: d.id,
        uid: other,
        name: data.groupName ||
          data.participantNames?.[other] ||
          data.participantPhones?.[other] ||
          "MitraChat friend"
      };
    })
    .filter(x => x.uid || x.name);

  if (!available.length) {
    alert("Forward karne ke liye pehle dusri chat ya group banao.");
    return;
  }

  const selected = prompt(
    "Forward to:\n\n" +
    available.map((x, i) => `${i + 1}. ${x.name}`).join("\n") +
    "\n\nNumber enter karo:"
  );

  const index = Number(selected) - 1;
  if (!Number.isInteger(index) || index < 0 || index >= available.length) return;

  const target = available[index];

  await addDoc(collection(db, "chats", target.id, "messages"), {
    text: message.text || "",
    type: message.type || "text",
    audioUrl: message.audioUrl || "",
    duration: message.duration || 0,
    from: me.uid,
    forwarded: true,
    status: "sent",
    createdAt: serverTimestamp()
  });

  await setDoc(doc(db, "chats", target.id), {
    lastMessage: message.text || (message.type === "audio" ? "🎤 Voice message" : ""),
    lastSender: me.uid,
    lastMessageAt: serverTimestamp()
  }, { merge: true });

  alert("Message forwarded!");
}


/* MESSAGE RENDER */

function renderMessage(messageDoc) {
  const message = messageDoc.data();

  if (message.hiddenFor?.includes(me.uid)) return;

  const mine = message.from === me.uid;
  const div = document.createElement("div");
  div.className = "msg " + (mine ? "me" : "them");

  if (message.forwarded) {
    const label = document.createElement("small");
    label.textContent = "↗ Forwarded";
    label.style.cssText = "display:block;color:#8490a2;margin-bottom:5px;";
    div.appendChild(label);
  }

  if (message.replyTo?.text) {
    const quote = document.createElement("small");
    quote.textContent = "↪ " + message.replyTo.text;
    quote.style.cssText = "display:block;padding:6px;border-left:3px solid #246bfe;margin-bottom:6px;color:#8490a2;overflow-wrap:anywhere;";
    div.appendChild(quote);
  }

  if (message.type === "audio" && message.audioUrl) {
    const audio = document.createElement("audio");
    audio.controls = true;
    audio.src = validPhotoURL(message.audioUrl);
    audio.style.cssText = "max-width:220px;width:100%;";
    div.appendChild(audio);
  } else {
    const text = document.createElement("span");
    text.textContent = message.text || "";
    div.appendChild(text);
  }

  const meta = document.createElement("small");
  meta.className = "meta";
  meta.textContent = formatTime(message.createdAt);

  if (mine) {
    const tick = document.createElement("span");
    tick.className = "tick" + (message.status === "seen" ? " seen" : "");
    tick.textContent = message.status === "seen" ? " ✓✓" : " ✓";
    meta.appendChild(tick);
  }

  div.appendChild(meta);

  const actions = document.createElement("button");
  actions.type = "button";
  actions.textContent = "⋮";
  actions.title = "Message options";
  actions.style.cssText = "float:right;border:0;background:transparent;color:#8490a2;padding:2px 5px;";
  actions.onclick = event => {
    event.stopPropagation();
    showMessageActions(messageDoc.id, message);
  };
  div.appendChild(actions);

  $("messages").appendChild(div);

  if (!mine && message.status !== "seen") {
    updateDoc(messageDoc.ref, { status: "seen" }).catch(console.error);
  }
}


/* TYPING */

function setTyping(flag) {
  if (!me || !currentChatId) return;

  setDoc(chatDoc(), {
    ["typing_" + me.uid]: flag
  }, { merge: true }).catch(console.error);
}


/* OPEN PRIVATE CHAT */

async function openChat(friend) {
  if (!me || !friend?.uid) return;

  stopChatListeners();
  clearTimeout(typingTimer);
  cancelReply();

  currentChatType = "private";
  friendUid = friend.uid;
  currentChatMembers = [me.uid, friend.uid];

  currentChatId = [me.uid, friend.uid].sort().join("_");

  await openChatScreen({
    id: currentChatId,
    name: friend.displayName || friend.phone || "MitraChat friend",
    photoURL: friend.photoURL || "",
    members: currentChatMembers,
    type: "private",
    friendUid: friend.uid,
    friendPhone: friend.phone || ""
  });
}


/* OPEN GROUP CHAT */

async function openGroupChat(chat) {
  if (!me || !chat?.id) return;

  stopChatListeners();
  clearTimeout(typingTimer);
  cancelReply();

  currentChatType = "group";
  friendUid = null;
  currentChatMembers = chat.participants || [];
  currentChatId = chat.id;

  await openChatScreen({
    id: chat.id,
    name: chat.groupName || "MitraChat Group",
    photoURL: "",
    members: currentChatMembers,
    type: "group"
  });
}


/* SHARED CHAT SCREEN */

async function openChatScreen(info) {
  const openingId = info.id;

  $("chatWith").textContent = info.name;

  const presence = $("friendPresence") || document.createElement("small");
  presence.id = "friendPresence";
  presence.style.cssText = "display:block;font-size:12px;margin-top:3px;color:#8490a2;";
  $("chatWith").insertAdjacentElement("afterend", presence);

  const avatar = document.querySelector(".chat-avatar");
  if (avatar) {
    avatar.innerHTML = "";
    const newAvatar = createAvatar(info.photoURL);
    avatar.appendChild(newAvatar);
  }

  $("typing").textContent = info.type === "group"
    ? `${info.members.length} members`
    : "Checking status...";

  $("messages").innerHTML = "";
  $("msgInput").value = "";
  show("chatBox");

  if (info.type === "private") {
    unsubPresence = onSnapshot(doc(db, "users", info.friendUid), snap => {
      const profile = snap.data() || {};
      const canSee = canSeePrivacy(profile, "lastSeen");

      if (!canSee) {
        presence.textContent = "Status hidden";
      } else if (profile.online === true) {
        presence.textContent = "● Online";
        presence.style.color = "#16a765";
      } else {
        const last = profile.lastSeen?.toDate?.();
        presence.textContent = last
          ? "Last seen " + last.toLocaleString([], {
              day: "numeric", month: "short",
              hour: "2-digit", minute: "2-digit"
            })
          : "Offline";
      }
    });
  } else {
    presence.textContent = `${info.members.length} group members`;
    addGroupControls();
  }

  try {
    if (info.type === "private") {
      await setDoc(doc(db, "chats", info.id), {
        participants: [me.uid, info.friendUid],
        participantPhones: {
          [me.uid]: me.phoneNumber || "",
          [info.friendUid]: info.friendPhone || ""
        },
        participantNames: {
          [me.uid]: myProfile.displayName || me.phoneNumber || "",
          [info.friendUid]: info.name
        },
        type: "private"
      }, { merge: true });
    }
  } catch (error) {
    console.error(error);
    $("typing").textContent = "Connection error";
    return;
  }

  if (currentChatId !== openingId) return;

  const messagesQuery = query(
    messageCollection(openingId),
    orderBy("createdAt")
  );

  let firstSnapshot = true;

  unsubscribe = onSnapshot(messagesQuery, snapshot => {
    $("messages").innerHTML = "";

    snapshot.forEach(messageDoc => {
      const message = messageDoc.data();

      if (!firstSnapshot && message.from !== me.uid) {
        notifyNewMessage({
          ...message,
          chatId: openingId
        }, info.name);
      }

      renderMessage(messageDoc);
    });

    firstSnapshot = false;
    $("messages").scrollTop = $("messages").scrollHeight;
  }, error => {
    console.error(error);
    $("typing").textContent = "Could not load messages";
  });

  unsubTyping = onSnapshot(chatDoc(), snap => {
    const data = snap.data() || {};

    if (info.type === "private") {
      $("typing").textContent =
        data["typing_" + info.friendUid] ? "typing..." : "";
    } else {
      const typingUsers = info.members.filter(uid =>
        uid !== me.uid && data["typing_" + uid]
      );
      $("typing").textContent = typingUsers.length
        ? "Someone is typing..."
        : `${info.members.length} members`;
    }
  });
}


/* GROUP CONTROLS */

function addGroupControls() {
  if ($("groupMembersBtn")) return;

  const button = document.createElement("button");
  button.id = "groupMembersBtn";
  button.type = "button";
  button.textContent = "＋ Add Members";
  button.style.cssText = "margin:6px;padding:7px 12px;border:0;border-radius:10px;background:#eaf1ff;color:#246bfe;";
  button.onclick = addGroupMembers;

  $("chatWith").parentElement.appendChild(button);
}

async function addGroupMembers() {
  if (currentChatType !== "group" || !currentChatId) return;

  const input = prompt("New members ke phone numbers comma se separate karke likho:");
  if (!input) return;

  const numbers = input.split(",").map(x => normalize(x.trim())).filter(Boolean);
  const newUids = [];

  for (const phone of numbers) {
    const result = await getDocs(query(
      collection(db, "users"),
      where("phone", "==", phone)
    ));

    result.forEach(d => {
      if (d.id !== me.uid && !currentChatMembers.includes(d.id)) {
        newUids.push(d.id);
      }
    });
  }

  if (!newUids.length) {
    alert("Koi naye MitraChat members nahi mile.");
    return;
  }

  await updateDoc(chatDoc(), {
    participants: arrayUnion(...newUids)
  });

  currentChatMembers = [...new Set([...currentChatMembers, ...newUids])];
  alert(newUids.length + " member(s) added!");
}


/* CREATE GROUP */

async function createGroup() {
  if (!me) return;

  const groupName = prompt("Group ka naam enter karo:");
  if (!groupName?.trim()) return;

  const input = prompt("Members ke phone numbers comma se separate karke likho:");
  if (!input) return;

  const numbers = input.split(",").map(x => normalize(x.trim())).filter(Boolean);
  const memberUids = [me.uid];

  for (const phone of numbers) {
    const result = await getDocs(query(
      collection(db, "users"),
      where("phone", "==", phone)
    ));

    result.forEach(d => {
      if (!memberUids.includes(d.id)) memberUids.push(d.id);
    });
  }

  if (memberUids.length < 2) {
    alert("Group banane ke liye kam se kam ek aur MitraChat member chahiye.");
    return;
  }

  try {
    const groupRef = await addDoc(collection(db, "chats"), {
      type: "group",
      groupName: groupName.trim(),
      participants: memberUids,
      createdBy: me.uid,
      createdAt: serverTimestamp(),
      lastMessage: "Group created",
      lastMessageAt: serverTimestamp()
    });

    alert("Group created!");
    await openGroupChat({
      id: groupRef.id,
      groupName: groupName.trim(),
      participants: memberUids
    });
  } catch (error) {
    console.error(error);
    alert("Group create error: " + error.message);
  }
}


/* SEND TEXT MESSAGE */

async function sendMessage() {
  if (!me || !currentChatId) return;

  const text = $("msgInput").value.trim();
  if (!text) return;

  const chatId = currentChatId;
  const reply = replyToMessage ? { ...replyToMessage } : null;

  $("msgSend").disabled = true;
  $("msgInput").value = "";
  setTyping(false);
  clearTimeout(typingTimer);

  try {
    await addDoc(messageCollection(chatId), {
      text,
      type: "text",
      from: me.uid,
      status: "sent",
      replyTo: reply,
      createdAt: serverTimestamp()
    });

    await setDoc(doc(db, "chats", chatId), {
      lastMessage: text,
      lastSender: me.uid,
      lastMessageAt: serverTimestamp()
    }, { merge: true });

    cancelReply();
  } catch (error) {
    console.error(error);
    $("msgInput").value = text;
    $("typing").textContent = "Message not sent";
  } finally {
    $("msgSend").disabled = false;
    $("msgInput").focus();
  }
}

if ($("msgSend")) $("msgSend").onclick = sendMessage;

if ($("msgInput")) {
  $("msgInput").addEventListener("keydown", event => {
    if (event.key === "Enter") {
      event.preventDefault();
      sendMessage();
    }
  });

  $("msgInput").addEventListener("input", () => {
    if (!currentChatId) return;
    setTyping(true);
    clearTimeout(typingTimer);
    typingTimer = setTimeout(() => setTyping(false), 2000);
  });
}


/* VOICE MESSAGE UI */

function setupVoiceButton() {
  if ($("voiceBtn") || !$("msgInput")) return;

  const button = document.createElement("button");
  button.id = "voiceBtn";
  button.type = "button";
  button.textContent = "🎤";
  button.title = "Record voice message";
  button.style.cssText = "border:0;border-radius:12px;padding:10px;background:#eaf1ff;color:#246bfe;font-size:19px;";

  $("msgInput").insertAdjacentElement("afterend", button);

  button.onclick = async () => {
    if (!mediaRecorder || mediaRecorder.state === "inactive") {
      await startVoiceRecording(button);
    } else {
      mediaRecorder.stop();
      button.textContent = "🎤";
    }
  };
}

async function startVoiceRecording(button) {
  if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
    alert("Voice recording is not supported in this browser.");
    return;
  }

  if (!currentChatId || !me) return;

  try {
    recordingStream = await navigator.mediaDevices.getUserMedia({ audio: true });
    audioChunks = [];

    const mime = MediaRecorder.isTypeSupported("audio/webm")
      ? "audio/webm"
      : "";

    mediaRecorder = new MediaRecorder(
      recordingStream,
      mime ? { mimeType: mime } : undefined
    );

    const startedAt = Date.now();

    mediaRecorder.ondataavailable = event => {
      if (event.data.size) audioChunks.push(event.data);
    };

    mediaRecorder.onstop = async () => {
      recordingStream?.getTracks().forEach(track => track.stop());

      const duration = Math.round((Date.now() - startedAt) / 1000);

      if (!audioChunks.length || duration < 1) {
        button.textContent = "🎤";
        return;
      }

      try {
        button.disabled = true;
        button.textContent = "⌛";

        const blob = new Blob(audioChunks, {
          type: mediaRecorder.mimeType || "audio/webm"
        });

        const chatId = currentChatId;
        const fileRef = ref(
          storage,
          `voiceMessages/${me.uid}/${chatId}/${Date.now()}.webm`
        );

        await uploadBytes(fileRef, blob);
        const audioUrl = await getDownloadURL(fileRef);

        await addDoc(messageCollection(chatId), {
          type: "audio",
          text: "",
          audioUrl,
          duration,
          from: me.uid,
          status: "sent",
          createdAt: serverTimestamp()
        });

        await setDoc(doc(db, "chats", chatId), {
          lastMessage: "🎤 Voice message",
          lastSender: me.uid,
          lastMessageAt: serverTimestamp()
        }, { merge: true });

      } catch (error) {
        console.error(error);
        alert("Voice upload failed: " + error.message);
      } finally {
        button.disabled = false;
        button.textContent = "🎤";
      }
    };

    mediaRecorder.start();
    button.textContent = "⏹";
    alert("Recording started. Stop button dabakar send karo.");

  } catch (error) {
    console.error(error);
    alert("Microphone permission nahi mili: " + error.message);
  }
}


/* BACK FROM CHAT */

if ($("backBtn")) {
  $("backBtn").onclick = () => {
    clearTimeout(typingTimer);
    setTyping(false);
    stopChatListeners();
    cancelReply();

    currentChatId = null;
    friendUid = null;
    currentChatType = "private";

    $("groupMembersBtn")?.remove();

    show("homeBox");
    renderSection("Chats");
  };
}


/* RECENT CHATS */

function loadRecentChats() {
  if (!me || currentSection !== "Chats") return;

  if (unsubChats) unsubChats();
  stopRecentPresenceListeners();

  const recentQuery = query(
    collection(db, "chats"),
    where("participants", "array-contains", me.uid)
  );

  unsubChats = onSnapshot(recentQuery, async snapshot => {
    const list = $("contactList");
    if (!list || currentSection !== "Chats") return;

    stopRecentPresenceListeners();
    list.innerHTML = "";

    const chats = snapshot.docs.map(d => ({
      id: d.id,
      ...d.data()
    })).sort((a, b) =>
      (b.lastMessageAt?.toMillis?.() || 0) -
      (a.lastMessageAt?.toMillis?.() || 0)
    );

    if (!chats.length) {
      const empty = document.createElement("p");
      empty.className = "note";
      empty.textContent = "No conversations yet. Find friends to start chatting.";
      list.appendChild(empty);
      return;
    }

    const heading = document.createElement("div");
    heading.className = "section";
    heading.textContent = "Recent conversations";
    list.appendChild(heading);

    for (const chat of chats) {
      if (currentSection !== "Chats") return;

      if (chat.type === "group" || chat.participants?.length > 2) {
        const row = document.createElement("div");
        row.className = "contact";
        row.dataset.search = (chat.groupName || "Group").toLowerCase();

        const avatar = createAvatar("");
        const info = document.createElement("div");
        info.className = "info";

        const title = document.createElement("b");
        title.textContent = chat.groupName || "MitraChat Group";

        const preview = document.createElement("small");
        preview.textContent = chat.lastMessage || "Group conversation";

        const time = document.createElement("small");
        time.textContent = formatTime(chat.lastMessageAt);

        info.append(title, preview, time);
        row.append(avatar, info);

        row.onclick = () => openGroupChat(chat);
        list.appendChild(row);
        continue;
      }

      const otherUid = chat.participants?.find(uid => uid !== me.uid);
      if (!otherUid) continue;

      let phone = chat.participantPhones?.[otherUid] || "";
      let name = chat.participantNames?.[otherUid] || phone || "MitraChat friend";
      let photoURL = "";

      try {
        const profileSnap = await getDoc(doc(db, "users", otherUid));
        if (profileSnap.exists()) {
          const profile = profileSnap.data();
          name = profile.displayName || name;
          phone = profile.phone || phone;
          photoURL = canSeePrivacy(profile, "profilePhoto")
            ? (profile.photoURL || "")
            : "";
        }
      } catch (error) {
        console.error(error);
      }

      if (currentSection !== "Chats") return;

      const row = document.createElement("div");
      row.className = "contact";
      row.dataset.search = (name + " " + phone).toLowerCase();

      const avatar = createAvatar(photoURL);
      avatar.style.position = "relative";

      const dot = document.createElement("span");
      dot.style.cssText = "position:absolute;right:0;bottom:0;width:12px;height:12px;border-radius:50%;background:#16a765;border:2px solid white;display:none;";
      avatar.appendChild(dot);

      const unsub = onSnapshot(doc(db, "users", otherUid), snap => {
        dot.style.display = snap.data()?.online ? "block" : "none";
      });
      recentPresenceUnsubs.push(unsub);

      const info = document.createElement("div");
      info.className = "info";

      const title = document.createElement("b");
      title.textContent = name;

      const number = document.createElement("small");
      number.textContent = phone;

      const preview = document.createElement("small");
      preview.textContent = chat.lastMessage || "Start a conversation";

      const time = document.createElement("small");
      time.textContent = formatTime(chat.lastMessageAt);

      info.append(title, number, preview, time);
      row.append(avatar, info);

      row.onclick = () => openChat({
        uid: otherUid, phone, displayName: name, photoURL
      });

      list.appendChild(row);
    }

    applyChatSearch();
  }, error => {
    console.error(error);
    showHomeMessage("Chat list error: " + error.message);
  });
}


/* SEARCH */

const chatSearch = document.querySelector(".wa-search input");

function applyChatSearch() {
  if (!chatSearch) return;

  const value = chatSearch.value.trim().toLowerCase();

  document.querySelectorAll("#contactList .contact").forEach(row => {
    row.style.display = (row.dataset.search || row.textContent.toLowerCase())
      .includes(value) ? "flex" : "none";
  });
}

if (chatSearch) chatSearch.addEventListener("input", applyChatSearch);


/* CONTACTS */

function normalize(number) {
  let value = number.replace(/[^\d+]/g, "");

  if (value.startsWith("+")) return value;
  if (value.startsWith("00")) return "+" + value.slice(2);
  if (value.startsWith("0")) value = value.slice(1);
  if (value.length === 10) return "+91" + value;
  if (value.length === 12 && value.startsWith("91")) return "+" + value;

  return null;
}

function inviteText() {
  return "Hey! Join me on MitraChat: " + location.href.split("#")[0];
}

function inviteBySms(number) {
  location.href = "sms:" + number + "?body=" + encodeURIComponent(inviteText());
}

function addRow(parent, name, phone, onTap, inviteNumber, photoURL = "") {
  const row = document.createElement("div");
  row.className = "contact";
  row.dataset.search = (name + " " + phone).toLowerCase();

  const avatar = createAvatar(photoURL);
  const info = document.createElement("div");
  info.className = "info";

  const title = document.createElement("b");
  title.textContent = name;

  const number = document.createElement("small");
  number.textContent = phone;

  info.append(title, number);
  row.append(avatar, info);

  if (inviteNumber) {
    const button = document.createElement("button");
    button.className = "inv";
    button.textContent = "Invite";
    button.onclick = event => {
      event.stopPropagation();
      inviteBySms(inviteNumber);
    };
    row.appendChild(button);
  } else {
    row.onclick = onTap;
  }

  parent.appendChild(row);
}

if ($("contactsBtn")) {
  $("contactsBtn").onclick = async () => {
    if (contactsPickerBusy) return;

    if (!navigator.contacts?.select) {
      showHomeMessage("Contacts picker supported nahi hai. Android Chrome mein try karo.");
      return;
    }

    contactsPickerBusy = true;
    $("contactsBtn").disabled = true;

    try {
      const picked = await navigator.contacts.select(["name", "tel"], { multiple: true });
      if (!picked?.length) return;

      const names = {};

      picked.forEach(contact => {
        (contact.tel || []).forEach(number => {
          const phone = normalize(number);
          if (phone && phone !== me.phoneNumber) {
            names[phone] = contact.name?.[0] || phone;
          }
        });
      });

      const numbers = Object.keys(names);
      const members = [];
      const found = new Set();

      for (let i = 0; i < numbers.length; i += 10) {
        const chunk = numbers.slice(i, i + 10);
        const result = await getDocs(query(
          collection(db, "users"),
          where("phone", "in", chunk)
        ));

        result.forEach(d => {
          const user = d.data();
          if (user.uid !== me.uid && user.phone) {
            found.add(user.phone);
            members.push(user);
          }
        });
      }

      const list = $("contactList");
      list.innerHTML = "";

      if (members.length) {
        const heading = document.createElement("div");
        heading.className = "section";
        heading.textContent = "On MitraChat";
        list.appendChild(heading);

        members.forEach(user => {
          addRow(list, user.displayName || names[user.phone] || user.phone,
            user.phone, () => openChat(user), null, user.photoURL || "");
        });
      }

      const others = numbers.filter(number => !found.has(number));

      if (others.length) {
        const heading = document.createElement("div");
        heading.className = "section";
        heading.textContent = "Invite to MitraChat";
        list.appendChild(heading);

        others.forEach(number => addRow(list, names[number], number, null, number));
      }

      showHomeMessage(members.length + " friend(s) found.");
      applyChatSearch();

    } catch (error) {
      console.error(error);
      showHomeMessage("Contacts error: " + error.message);
    } finally {
      contactsPickerBusy = false;
      $("contactsBtn").disabled = false;
    }
  };
}


/* INVITE */

async function shareInvite() {
  const text = inviteText();

  if (navigator.share) {
    try {
      await navigator.share({ title: "MitraChat", text });
    } catch (error) {
      if (error.name !== "AbortError") showHomeMessage("Sharing failed.");
    }
  } else {
    try {
      await navigator.clipboard.writeText(text);
      showHomeMessage("Invite link copied.");
    } catch {
      showHomeMessage("Could not share invite link.");
    }
  }
}

if ($("inviteBtn")) $("inviteBtn").onclick = shareInvite;


/* STATUS */

function statusTime(timestamp) {
  if (!timestamp?.toDate) return "Just now";

  return timestamp.toDate().toLocaleString([], {
    day: "numeric", month: "short",
    hour: "2-digit", minute: "2-digit"
  });
}

function renderStatusCards(list) {
  if (!list) return;

  list.innerHTML = "";

  const active = statusCache.filter(s =>
    (s.expiresAt?.toMillis?.() || 0) > Date.now()
  ).sort((a, b) =>
    (b.createdAt?.toMillis?.() || 0) -
    (a.createdAt?.toMillis?.() || 0)
  );

  if (!active.length) {
    list.textContent = "No status updates yet.";
    return;
  }

  active.forEach(status => {
    const card = document.createElement("div");
    card.style.cssText = "background:#fff;border:1px solid #e8edf5;border-radius:18px;padding:17px;margin-bottom:12px;";

    const name = document.createElement("b");
    name.textContent = status.name || "MitraChat user";

    const time = document.createElement("small");
    time.style.cssText = "display:block;color:#8490a2;margin:5px 0 12px;";
    time.textContent = statusTime(status.createdAt);

    const text = document.createElement("p");
    text.textContent = status.text || "";
    text.style.cssText = "white-space:pre-wrap;overflow-wrap:anywhere;";

    card.append(name, time, text);
    list.appendChild(card);
  });
}

function renderUpdates(view) {
  view.innerHTML = `
    <div class="wa-section-title">
      <div><h2>Updates</h2><p>Share moments and see what's new.</p></div>
      <span class="chat-count-icon">◉</span>
    </div>

    <div style="background:#fff;border:1px solid #e8edf5;border-radius:20px;padding:18px;margin-top:20px;">
      <h3>Share a text status</h3>
      <textarea id="statusInput" maxlength="500" placeholder="What's on your mind?" style="width:100%;min-height:105px;padding:13px;border:1px solid #dce5f2;border-radius:13px;box-sizing:border-box;font:inherit;"></textarea>
      <div style="display:flex;justify-content:space-between;align-items:center;margin-top:12px;">
        <small id="statusMessage">Maximum 500 characters</small>
        <button id="shareStatusBtn" style="border:0;background:#246bfe;color:white;padding:12px 20px;border-radius:12px;">Share Status</button>
      </div>
    </div>

    <div style="margin-top:25px;"><h3>Recent Updates</h3><div id="statusList"></div></div>
  `;

  const input = $("statusInput");
  const button = $("shareStatusBtn");
  const message = $("statusMessage");
  const list = $("statusList");

  button.onclick = async () => {
    const text = input.value.trim();
    if (!text) {
      message.textContent = "Please write something first.";
      return;
    }

    try {
      button.disabled = true;
      await addDoc(collection(db, "statuses"), {
        uid: me.uid,
        name: myProfile.displayName || "MitraChat user",
        photoURL: myProfile.photoURL || "",
        text,
        createdAt: serverTimestamp(),
        expiresAt: Timestamp.fromMillis(Date.now() + 86400000)
      });

      input.value = "";
      message.textContent = "Status shared!";
    } catch (error) {
      message.textContent = "Status error: " + error.message;
    } finally {
      button.disabled = false;
    }
  };

  unsubStatuses = onSnapshot(query(
    collection(db, "statuses"),
    where("expiresAt", ">", Timestamp.now())
  ), snapshot => {
    statusCache = snapshot.docs.map(d => ({ id: d.id, ...d.data() }));
    renderStatusCards(list);
  }, error => {
    console.error(error);
    list.textContent = "Could not load statuses: " + error.message;
  });

  statusTimer = setInterval(() => {
    if (currentSection === "Updates") renderStatusCards(list);
  }, 30000);
}


/* SECTIONS */

function getFeatureView() {
  let view = $("featureView");

  if (!view) {
    view = document.createElement("section");
    view.id = "featureView";
    view.className = "wa-content";
    view.style.display = "none";

    const content = document.querySelector(".wa-content");
    if (content) content.insertAdjacentElement("afterend", view);
    else $("homeBox")?.appendChild(view);
  }

  return view;
}

function setActiveNavigation(section) {
  document.querySelectorAll(".wa-tab").forEach(button => {
    button.classList.toggle("active", button.textContent.trim() === section);
  });

  document.querySelectorAll(".bottom-tab").forEach(button => {
    const label = button.querySelector("small")?.textContent.trim();
    button.classList.toggle("active", label === section);
  });
}

function renderSection(section) {
  if (!me) return;

  currentSection = section;
  stopStatusListener();

  if (section !== "Chats") stopRecentPresenceListeners();

  const chatContent = document.querySelector(".wa-content");
  const view = getFeatureView();
  const newChatButton = $("newChatBtn");

  if (section === "Chats") {
    if (chatContent) chatContent.style.display = "block";
    view.style.display = "none";
    if (newChatButton) newChatButton.style.display = "flex";
    showHomeMessage("");
    setActiveNavigation("Chats");
    loadRecentChats();
    return;
  }

  if (chatContent) chatContent.style.display = "none";
  view.style.display = "block";
  if (newChatButton) newChatButton.style.display = "none";

  setActiveNavigation(section);

  if (section === "Updates") {
    renderUpdates(view);
    return;
  }

  if (section === "Communities") {
    view.innerHTML = `
      <div class="wa-section-title"><div><h2>Communities</h2><p>Bring people together.</p></div><span class="chat-count-icon">◎</span></div>
      <div style="margin-top:25px;background:#fff;padding:25px;border-radius:20px;text-align:center;">
        <h3>Community Groups</h3>
        <p style="color:#8490a2;">Abhi group chat create kar sakte ho. Full community channels abhi available nahi hain.</p>
        <button id="createGroupBtn" style="background:#246bfe;color:#fff;border:0;border-radius:12px;padding:12px 20px;">＋ Create Group</button>
      </div>
    `;
    $("createGroupBtn").onclick = createGroup;
    return;
  }

  if (section === "Calls") {
    view.innerHTML = `
      <div class="wa-section-title"><div><h2>Calls</h2><p>Connect with friends.</p></div><span class="chat-count-icon">☎</span></div>
      <div style="margin-top:25px;background:#fff;padding:25px;border-radius:20px;text-align:center;">
        <h3>Voice & Video Calls</h3>
        <p style="color:#8490a2;">Calling feature abhi available nahi hai.</p>
      </div>
    `;
  }
}


/* PROFILE PHOTO INPUT */

function setupProfilePhoto() {
  if ($("photoURL")) return;

  const wrapper = document.createElement("div");
  wrapper.style.cssText = "margin:15px 0;";

  wrapper.innerHTML = `
    <label style="display:block;margin-bottom:8px;font-weight:600;">Profile Photo URL</label>
    <input id="photoURL" type="url" placeholder="https://example.com/photo.jpg" style="width:100%;padding:13px;border:1px solid #dce5f2;border-radius:12px;box-sizing:border-box;">
    <img id="photoPreview" alt="Profile preview" style="width:85px;height:85px;object-fit:cover;border-radius:50%;margin-top:12px;display:none;">
  `;

  $("about").insertAdjacentElement("afterend", wrapper);

  $("photoURL").addEventListener("input", () => {
    const url = validPhotoURL($("photoURL").value.trim());
    const preview = $("photoPreview");

    if (url) {
      preview.src = url;
      preview.style.display = "block";
    } else {
      preview.removeAttribute("src");
      preview.style.display = "none";
    }
  });
}


/* OPEN PROFILE */

function openProfile() {
  if (!me) return;

  setupProfilePhoto();
  setupPrivacySettings();

  $("profilePhone").textContent = me.phoneNumber || "";

  const avatar = $("profileAvatar");
  if (avatar) {
    avatar.innerHTML = "";
    avatar.appendChild(createAvatar(myProfile.photoURL));
  }

  $("profileMsg").textContent = "";
  $("displayName").value = myProfile.displayName || "";
  $("about").value = myProfile.about || "";
  $("photoURL").value = myProfile.photoURL || "";
  $("photoURL").dispatchEvent(new Event("input"));

  $("privacyLastSeen").value = privacyValue("lastSeen");
  $("privacyPhoto").value = privacyValue("profilePhoto");

  show("profileBox");
}

if ($("profileBtn")) $("profileBtn").onclick = openProfile;
if ($("bottomProfileBtn")) $("bottomProfileBtn").onclick = openProfile;

if ($("profileBackBtn")) {
  $("profileBackBtn").onclick = () => {
    show("homeBox");
    renderSection("Chats");
  };
}


/* SAVE PROFILE */

if ($("saveProfileBtn")) {
  $("saveProfileBtn").onclick = async () => {
    if (!me) return;

    const name = $("displayName").value.trim();
    const about = $("about").value.trim();
    const photoURL = $("photoURL").value.trim();

    if (!name) {
      $("profileMsg").textContent = "Please enter your name.";
      return;
    }

    if (photoURL && !validPhotoURL(photoURL)) {
      $("profileMsg").textContent = "Valid HTTPS photo URL enter karo.";
      return;
    }

    try {
      $("saveProfileBtn").disabled = true;
      $("profileMsg").textContent = "Saving profile...";

      const updated = {
        uid: me.uid,
        phone: me.phoneNumber || "",
        displayName: name,
        about,
        photoURL: photoURL ? validPhotoURL(photoURL) : "",
        privacy: {
          lastSeen: $("privacyLastSeen").value,
          profilePhoto: $("privacyPhoto").value
        },
        updatedAt: serverTimestamp()
      };

      await setDoc(doc(db, "users", me.uid), updated, { merge: true });

      myProfile = { ...myProfile, ...updated };

      $("homeName").textContent = name;
      updateHomeAvatar(myProfile.photoURL);

      $("profileMsg").textContent = "Profile saved successfully!";
      show("homeBox");
      renderSection("Chats");

    } catch (error) {
      console.error(error);
      $("profileMsg").textContent = "Save error: " + error.message;
    } finally {
      $("saveProfileBtn").disabled = false;
    }
  };
}


/* NOTIFICATION SETTINGS BUTTON */

function addNotificationButton() {
  if ($("notificationSettingsBtn")) return;

  const button = document.createElement("button");
  button.id = "notificationSettingsBtn";
  button.type = "button";
  button.textContent = "🔔 Enable Notifications";
  button.style.cssText = "display:block;width:100%;margin-top:12px;padding:12px;border:1px solid #dce5f2;border-radius:12px;background:#fff;color:#246bfe;";
  button.onclick = enableNotifications;

  $("privacySettings")?.insertAdjacentElement("afterend", button);
}


/* LOGOUT */

if ($("logoutBtn")) {
  $("logoutBtn").onclick = async () => {
    try {
      stopPresence();
      stopChatListeners();
      stopStatusListener();
      stopRecentChatsListener();

      clearTimeout(typingTimer);
      await signOut(auth);
    } catch (error) {
      showHomeMessage(error.message);
    }
  };
}


/* NEW CHAT */

if ($("newChatBtn")) {
  $("newChatBtn").onclick = () => $("contactsBtn")?.click();
}


/* HEADER SEARCH */

const headerSearchButton = document.querySelector(".wa-header-actions .header-icon");

if (headerSearchButton) {
  headerSearchButton.onclick = () => {
    renderSection("Chats");
    chatSearch?.focus();
    chatSearch?.scrollIntoView({ behavior: "smooth", block: "center" });
  };
}


/* HEADER MORE MENU */

const headerButtons = document.querySelectorAll(".wa-header-actions .header-icon");

if (headerButtons.length > 1) {
  headerButtons[1].onclick = () => {
    const choice = prompt(
      "MitraChat Menu:\n\n1. Create Group\n2. Enable Notifications\n3. Open Profile"
    );

    if (choice === "1") createGroup();
    if (choice === "2") enableNotifications();
    if (choice === "3") openProfile();
  };
}


/* NAVIGATION */

function handleNavigation(button) {
  if (button.id === "bottomProfileBtn") {
    openProfile();
    return;
  }

  const label = (
    button.querySelector("small")?.textContent ||
    button.textContent
  ).trim();

  if (["Chats", "Updates", "Communities", "Calls"].includes(label)) {
    show("homeBox");
    renderSection(label);
  }
}

document.querySelectorAll(".wa-tab, .bottom-tab").forEach(button => {
  button.addEventListener("click", event => {
    event.preventDefault();
    handleNavigation(button);
  });
});


/* ADD DYNAMIC FEATURES */

setupVoiceButton();
addNotificationButton();
