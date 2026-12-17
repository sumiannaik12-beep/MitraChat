
import {
  initializeApp
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";

import {
  getAuth,
  RecaptchaVerifier,
  signInWithPhoneNumber,
  onAuthStateChanged,
  signOut
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";

import {
  getFirestore,
  doc,
  setDoc,
  getDoc,
  updateDoc,
  deleteDoc,
  arrayUnion,
  collection,
  query,
  where,
  getDocs,
  addDoc,
  orderBy,
  onSnapshot,
  serverTimestamp,
  Timestamp
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";


/* FIREBASE CONFIG */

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


/* APP STATE */

let confirmation = null;
let recaptchaVerifier = null;

let unsubscribe = null;
let unsubTyping = null;
let unsubPresence = null;
let unsubChats = null;
let unsubStatuses = null;

let recentPresenceUnsubs = [];

let statusTimer = null;
let statusCache = [];

let typingTimer = null;
let presenceTimer = null;

let currentChatId = null;
let friendUid = null;
let me = null;

let contactsPickerBusy = false;
let currentSection = "Chats";
let myProfile = {};

let replyToMessage = null;


/* SCREEN CONTROL */

function show(which) {
  [
    "loginBox",
    "homeBox",
    "chatBox",
    "profileBox"
  ].forEach(id => {
    const element = $(id);
    if (!element) return;

    element.style.display =
      id === which
        ? (id === "chatBox" ? "flex" : "block")
        : "none";
  });
}

function showHomeMessage(message) {
  if ($("homeMsg")) {
    $("homeMsg").textContent = message;
  }
}


/* PRESENCE SYSTEM */

async function updateMyPresence(isOnline) {
  if (!auth.currentUser) return;

  try {
    const presenceData = isOnline
      ? {
          online: true,
          lastActive: serverTimestamp()
        }
      : {
          online: false,
          lastSeen: serverTimestamp()
        };

    await setDoc(
      doc(db, "users", auth.currentUser.uid),
      presenceData,
      { merge: true }
    );

  } catch (error) {
    console.error("Presence error:", error);
  }
}

function startPresence() {
  if (presenceTimer) clearInterval(presenceTimer);

  updateMyPresence(true);

  presenceTimer = setInterval(() => {
    updateMyPresence(true);
  }, 30000);
}

function stopPresence() {
  if (presenceTimer) clearInterval(presenceTimer);

  presenceTimer = null;
  updateMyPresence(false);
}

window.addEventListener("pagehide", stopPresence);


/* SAFE PHOTO URL */

function validPhotoURL(value) {
  if (!value) return "";

  try {
    const url = new URL(value);
    return url.protocol === "https:" ? url.href : "";
  } catch {
    return "";
  }
}


/* CREATE AVATAR */

function createAvatar(photoURL, fallback = "👤") {
  const avatar = document.createElement("div");
  avatar.className = "avatar";

  const safeURL = validPhotoURL(photoURL);

  if (safeURL) {
    const image = document.createElement("img");

    image.src = safeURL;
    image.alt = "Profile photo";
    image.loading = "lazy";

    image.style.cssText = `
      width:100%;
      height:100%;
      object-fit:cover;
      border-radius:50%;
    `;

    image.onerror = () => {
      avatar.textContent = fallback;
    };

    avatar.appendChild(image);
  } else {
    avatar.textContent = fallback;
  }

  return avatar;
}


/* UPDATE HOME AVATAR */

function updateHomeAvatar(photoURL) {
  const element = $("homeAvatar");
  if (!element) return;

  const safeURL = validPhotoURL(photoURL);

  if (element.tagName === "IMG") {
    element.src = safeURL || "";
    element.style.display = safeURL ? "block" : "none";
    return;
  }

  element.innerHTML = "";

  if (safeURL) {
    const image = document.createElement("img");

    image.src = safeURL;
    image.alt = "My profile photo";

    image.style.cssText = `
      width:100%;
      height:100%;
      object-fit:cover;
      border-radius:50%;
    `;

    image.onerror = () => {
      element.textContent = "👤";
    };

    element.appendChild(image);
  } else {
    element.textContent = "👤";
  }
}


/* NAVIGATION */

function getFeatureView() {
  let view = $("featureView");

  if (!view) {
    view = document.createElement("section");
    view.id = "featureView";
    view.className = "wa-content";
    view.style.display = "none";

    const content = document.querySelector(".wa-content");

    if (content) {
      content.insertAdjacentElement("afterend", view);
    } else if ($("homeBox")) {
      $("homeBox").appendChild(view);
    }
  }

  return view;
}

function setActiveNavigation(section) {
  document.querySelectorAll(".wa-tab").forEach(button => {
    button.classList.toggle(
      "active",
      button.textContent.trim() === section
    );
  });

  document.querySelectorAll(".bottom-tab").forEach(button => {
    const label = button.querySelector("small")?.textContent.trim();

    button.classList.toggle(
      "active",
      label === section ||
      (section === "Profile" && button.id === "bottomProfileBtn")
    );
  });
}


/* CLEANUP LISTENERS */

function stopChatListeners() {
  if (unsubscribe) unsubscribe();
  if (unsubTyping) unsubTyping();
  if (unsubPresence) unsubPresence();

  unsubscribe = null;
  unsubTyping = null;
  unsubPresence = null;
}

function stopRecentPresenceListeners() {
  recentPresenceUnsubs.forEach(unsub => {
    try {
      unsub();
    } catch (error) {
      console.error(error);
    }
  });

  recentPresenceUnsubs = [];
}

function stopRecentChatsListener() {
  if (unsubChats) {
    unsubChats();
    unsubChats = null;
  }

  stopRecentPresenceListeners();
}

function stopStatusListener() {
  if (unsubStatuses) {
    unsubStatuses();
    unsubStatuses = null;
  }

  if (statusTimer) {
    clearInterval(statusTimer);
    statusTimer = null;
  }

  statusCache = [];
}


/* STATUS HELPERS */

function statusTime(timestamp) {
  if (!timestamp?.toDate) return "Just now";

  return timestamp.toDate().toLocaleString([], {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit"
  });
}

function renderStatusCards(list) {
  if (!list) return;

  list.innerHTML = "";

  const activeStatuses = statusCache
    .filter(status => {
      return (status.expiresAt?.toMillis?.() || 0) > Date.now();
    })
    .sort((a, b) => {
      return (b.createdAt?.toMillis?.() || 0) -
        (a.createdAt?.toMillis?.() || 0);
    });

  if (!activeStatuses.length) {
    const empty = document.createElement("div");

    empty.style.cssText =
      "text-align:center;padding:35px 20px;color:#8490a2;";

    empty.textContent =
      "No status updates yet. Be the first to share one!";

    list.appendChild(empty);
    return;
  }

  activeStatuses.forEach(status => {
    const card = document.createElement("div");

    card.style.cssText = `
      background:#fff;
      border:1px solid #e8edf5;
      border-radius:18px;
      padding:17px;
      margin-bottom:12px;
      box-shadow:0 4px 15px rgba(30,70,130,.05);
    `;

    const top = document.createElement("div");

    top.style.cssText =
      "display:flex;align-items:center;gap:10px;margin-bottom:12px;";

    const avatar = createAvatar(status.photoURL);

    avatar.style.cssText +=
      "width:42px;height:42px;flex-shrink:0;overflow:hidden;";

    const nameArea = document.createElement("div");
    nameArea.style.flex = "1";

    const name = document.createElement("b");
    name.textContent = status.name || "MitraChat user";

    const time = document.createElement("small");

    time.style.cssText =
      "display:block;color:#8490a2;margin-top:4px;";

    time.textContent = statusTime(status.createdAt);

    nameArea.append(name, time);
    top.append(avatar, nameArea);

    const message = document.createElement("p");

    message.style.cssText =
      "color:#35445c;line-height:1.6;margin:0;white-space:pre-wrap;overflow-wrap:anywhere;";

    message.textContent = status.text || "";

    card.append(top, message);
    list.appendChild(card);
  });
}


/* UPDATES SECTION */

function renderUpdates(featureView) {
  featureView.innerHTML = `
    <div class="wa-section-title">
      <div>
        <h2>Updates</h2>
        <p>Share moments and see what's new.</p>
      </div>
      <span class="chat-count-icon">◉</span>
    </div>

    <div style="
      background:#fff;
      border:1px solid #e8edf5;
      border-radius:20px;
      padding:18px;
      margin-top:20px;
    ">
      <h3>Share a text status</h3>

      <textarea
        id="statusInput"
        maxlength="500"
        placeholder="What's on your mind?"
        style="
          width:100%;
          min-height:105px;
          padding:13px;
          border:1px solid #dce5f2;
          border-radius:13px;
          box-sizing:border-box;
          font:inherit;
        "
      ></textarea>

      <div style="
        display:flex;
        justify-content:space-between;
        align-items:center;
        gap:10px;
        margin-top:12px;
      ">
        <small id="statusMessage">Maximum 500 characters</small>

        <button id="shareStatusBtn" style="
          border:0;
          background:#246bfe;
          color:white;
          padding:12px 20px;
          border-radius:12px;
          font-weight:600;
        ">Share Status</button>
      </div>
    </div>

    <div style="margin-top:25px;">
      <h3>Recent Updates</h3>
      <div id="statusList"></div>
    </div>
  `;

  const input = $("statusInput");
  const button = $("shareStatusBtn");
  const message = $("statusMessage");
  const list = $("statusList");

  button.onclick = async () => {
    if (!me) return;

    const text = input.value.trim();

    if (!text) {
      message.textContent = "Please write something first.";
      return;
    }

    try {
      button.disabled = true;
      button.textContent = "Sharing...";

      await addDoc(collection(db, "statuses"), {
        uid: me.uid,
        name: myProfile.displayName || "MitraChat user",
        photoURL: myProfile.photoURL || "",
        text,
        createdAt: serverTimestamp(),
        expiresAt: Timestamp.fromMillis(
          Date.now() + 24 * 60 * 60 * 1000
        )
      });

      input.value = "";
      message.textContent = "Status shared successfully!";

    } catch (error) {
      console.error(error);
      message.textContent = "Status error: " + error.message;

    } finally {
      button.disabled = false;
      button.textContent = "Share Status";
    }
  };

  const statusQuery = query(
    collection(db, "statuses"),
    where("expiresAt", ">", Timestamp.now())
  );

  unsubStatuses = onSnapshot(
    statusQuery,
    snapshot => {
      statusCache = snapshot.docs.map(d => ({
        id: d.id,
        ...d.data()
      }));

      renderStatusCards(list);
    },
    error => {
      console.error(error);
      list.textContent = "Could not load statuses: " + error.message;
    }
  );

  statusTimer = setInterval(() => {
    if (currentSection === "Updates") {
      renderStatusCards(list);
    }
  }, 30000);
}


/* RENDER SECTIONS */

function renderSection(section) {
  if (!me) return;

  currentSection = section;

  stopStatusListener();

  if (section !== "Chats") {
    stopRecentPresenceListeners();
  }

  const chatContent = document.querySelector(".wa-content");
  const featureView = getFeatureView();
  const newChatButton = $("newChatBtn");

  if (section === "Chats") {
    if (chatContent) chatContent.style.display = "block";

    featureView.style.display = "none";

    if (newChatButton) newChatButton.style.display = "flex";

    showHomeMessage("");
    setActiveNavigation("Chats");
    loadRecentChats();
    return;
  }

  if (chatContent) chatContent.style.display = "none";

  featureView.style.display = "block";

  if (newChatButton) newChatButton.style.display = "none";

  setActiveNavigation(section);

  if (section === "Updates") {
    renderUpdates(featureView);
    return;
  }

  const views = {
    Communities: {
      icon: "◎",
      title: "Communities",
      description: "Bring people together in one place.",
      message: "Communities are coming soon.",
      action: "Create a community"
    },

    Calls: {
      icon: "☎",
      title: "Calls",
      description: "Connect with friends through calls.",
      message: "Voice and video calling are coming soon.",
      action: "Call feature coming soon"
    }
  };

  const view = views[section];
  if (!view) return;

  featureView.innerHTML = `
    <div class="wa-section-title">
      <div>
        <h2>${view.title}</h2>
        <p>${view.description}</p>
      </div>
      <span class="chat-count-icon">${view.icon}</span>
    </div>

    <div style="
      margin-top:28px;
      padding:35px 20px;
      background:#fff;
      border:1px solid #e8edf5;
      border-radius:22px;
      text-align:center;
    ">
      <div style="
        width:75px;height:75px;margin:0 auto 18px;
        display:flex;align-items:center;justify-content:center;
        border-radius:24px;background:#eaf2ff;color:#246bfe;
        font-size:35px;
      ">${view.icon}</div>

      <h3>${view.action}</h3>
      <p style="color:#8490a2;">${view.message}</p>
    </div>
  `;
}


/* RECAPTCHA */

function getRecaptcha() {
  if (!recaptchaVerifier) {
    recaptchaVerifier = new RecaptchaVerifier(
      auth,
      "recaptcha",
      { size: "invisible" }
    );
  }

  return recaptchaVerifier;
}

function resetRecaptcha() {
  if (recaptchaVerifier) {
    try {
      recaptchaVerifier.clear();
    } catch (error) {}

    recaptchaVerifier = null;
  }
}


/* SEND OTP */

if ($("sendBtn")) {
  $("sendBtn").onclick = async () => {
    const phone = $("phone").value.trim();

    if (!/^\+[1-9]\d{7,14}$/.test(phone)) {
      $("msg").textContent =
        "Country code ke saath number likho. Example: +919876543210";
      return;
    }

    try {
      $("sendBtn").disabled = true;
      $("msg").textContent = "Sending OTP...";

      confirmation = await signInWithPhoneNumber(
        auth,
        phone,
        getRecaptcha()
      );

      $("otp").style.display = "block";
      $("verifyBtn").style.display = "block";

      $("msg").textContent = "OTP sent successfully. Enter your OTP.";

    } catch (error) {
      console.error(error);
      $("msg").textContent = "OTP error: " + error.message;
      resetRecaptcha();

    } finally {
      $("sendBtn").disabled = false;
    }
  };
}


/* VERIFY OTP */

if ($("verifyBtn")) {
  $("verifyBtn").onclick = async () => {
    if (!confirmation) {
      $("msg").textContent = "Please request OTP first.";
      return;
    }

    const otp = $("otp").value.trim();

    if (!/^\d{6}$/.test(otp)) {
      $("msg").textContent = "Please enter the 6-digit OTP.";
      return;
    }

    try {
      $("verifyBtn").disabled = true;
      $("msg").textContent = "Verifying OTP...";

      await confirmation.confirm(otp);
      $("msg").textContent = "Login successful.";

    } catch (error) {
      console.error(error);
      $("msg").textContent = "OTP error: " + error.message;

    } finally {
      $("verifyBtn").disabled = false;
    }
  };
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


/* AUTH STATE */

onAuthStateChanged(auth, async user => {
  me = user;

  if (user) {
    startPresence();
    show("homeBox");

    if ($("myNum")) {
      $("myNum").textContent = user.phoneNumber || "";
    }

    try {
      const userRef = doc(db, "users", user.uid);

      await setDoc(userRef, {
        uid: user.uid,
        phone: user.phoneNumber || ""
      }, { merge: true });

      const profileSnap = await getDoc(userRef);
      const profile = profileSnap.data() || {};

      myProfile = profile;

      if ($("homeName")) {
        $("homeName").textContent =
          profile.displayName || "Welcome back!";
      }

      if ($("displayName")) {
        $("displayName").value = profile.displayName || "";
      }

      if ($("about")) {
        $("about").value = profile.about || "";
      }

      if ($("profilePhone")) {
        $("profilePhone").textContent = user.phoneNumber || "";
      }

      updateHomeAvatar(profile.photoURL || "");

    } catch (error) {
      console.error(error);
      showHomeMessage("Profile loading error: " + error.message);
    }

    renderSection("Chats");

  } else {
    stopPresence();
    stopChatListeners();
    stopStatusListener();
    stopRecentChatsListener();

    currentChatId = null;
    friendUid = null;
    replyToMessage = null;
    myProfile = {};

    show("loginBox");
  }
});


/* CHAT HELPERS */

function chatDoc() {
  return doc(db, "chats", currentChatId);
}

function formatTime(timestamp) {
  if (!timestamp?.toDate) return "";

  return timestamp.toDate().toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit"
  });
}

function setTyping(flag) {
  if (!me || !currentChatId) return;

  setDoc(
    chatDoc(),
    { ["typing_" + me.uid]: flag },
    { merge: true }
  ).catch(error => console.error(error));
}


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

      const copied = document.execCommand("copy");
      area.remove();

      if (!copied) throw new Error("Copy not supported");
    }

    alert("Message copied!");

  } catch (error) {
    alert("Copy failed. Please try again.");
  }
}

async function showMessageActions(messageId, message) {
  const options =
    "Message Options:\n\n" +
    "1. Reply\n" +
    "2. Copy\n" +
    "3. Delete for me\n" +
    "4. Delete for everyone\n" +
    "5. Forward";

  const choice = prompt(options);

  if (!choice) return;

  const messageRef = doc(
    db,
    "chats",
    currentChatId,
    "messages",
    messageId
  );

  try {
    if (choice === "1") {
      replyToMessage = {
        id: messageId,
        text: message.text || ""
      };

      $("msgInput").placeholder =
        "Replying: " + replyToMessage.text;

      $("msgInput").focus();
    }

    else if (choice === "2") {
      await copyMessage(message.text || "");
    }

    else if (choice === "3") {
      await updateDoc(messageRef, {
        hiddenFor: arrayUnion(me.uid)
      });

      alert("Message deleted for you.");
    }

    else if (choice === "4") {
      if (message.from !== me.uid) {
        alert("You can delete only your own messages for everyone.");
        return;
      }

      await deleteDoc(messageRef);
      alert("Message deleted for everyone.");
    }

    else if (choice === "5") {
      await forwardMessage(message);
    }

  } catch (error) {
    console.error("Message action error:", error);
    alert("Action failed: " + error.message);
  }
}


/* FORWARD MESSAGE */

async function forwardMessage(message) {
  const chatsSnapshot = await getDocs(
    query(
      collection(db, "chats"),
      where("participants", "array-contains", me.uid)
    )
  );

  const availableChats = chatsSnapshot.docs
    .filter(d => d.id !== currentChatId)
    .map(d => {
      const data = d.data();

      const otherUid = data.participants?.find(
        uid => uid !== me.uid
      );

      return {
        id: d.id,
        uid: otherUid,
        name:
          data.participantNames?.[otherUid] ||
          data.participantPhones?.[otherUid] ||
          "MitraChat friend"
      };
    })
    .filter(chat => chat.uid);

  if (!availableChats.length) {
    alert("Forward karne ke liye pehle kisi aur se chat karo.");
    return;
  }

  const options = availableChats
    .map((chat, index) => `${index + 1}. ${chat.name}`)
    .join("\n");

  const selected = prompt(
    "Forward message to:\n\n" + options +
    "\n\nNumber enter karo:"
  );

  const index = Number(selected) - 1;

  if (
    !Number.isInteger(index) ||
    index < 0 ||
    index >= availableChats.length
  ) return;

  const target = availableChats[index];

  await addDoc(
    collection(db, "chats", target.id, "messages"),
    {
      text: message.text || "",
      from: me.uid,
      status: "sent",
      forwarded: true,
      createdAt: serverTimestamp()
    }
  );

  await setDoc(
    doc(db, "chats", target.id),
    {
      lastMessage: message.text || "",
      lastSender: me.uid,
      lastMessageAt: serverTimestamp()
    },
    { merge: true }
  );

  alert("Message forwarded!");
}


/* OPEN CHAT */

async function openChat(friend) {
  if (!me || !friend?.uid) return;

  stopChatListeners();
  clearTimeout(typingTimer);

  replyToMessage = null;
  showHomeMessage("");

  friendUid = friend.uid;

  currentChatId = [
    me.uid,
    friend.uid
  ].sort().join("_");

  const openingChatId = currentChatId;

  let friendName =
    friend.displayName || friend.phone || "MitraChat friend";

  let friendPhoto = friend.photoURL || "";

  try {
    const friendSnap = await getDoc(doc(db, "users", friend.uid));

    if (friendSnap.exists()) {
      const profile = friendSnap.data();

      friendName = profile.displayName || friendName;
      friendPhoto = profile.photoURL || friendPhoto;
    }
  } catch (error) {
    console.error(error);
  }

  if (currentChatId !== openingChatId) return;

  $("chatWith").textContent = friendName;

  let presenceLabel = $("friendPresence");

  if (!presenceLabel) {
    presenceLabel = document.createElement("small");
    presenceLabel.id = "friendPresence";

    presenceLabel.style.cssText =
      "display:block;font-size:12px;margin-top:3px;color:#8490a2;";

    $("chatWith").insertAdjacentElement("afterend", presenceLabel);
  }

  presenceLabel.textContent = "Checking status...";

  unsubPresence = onSnapshot(
    doc(db, "users", friend.uid),

    snapshot => {
      const profile = snapshot.data() || {};

      if (profile.online === true) {
        presenceLabel.textContent = "● Online";
        presenceLabel.style.color = "#16a765";
      } else {
        const lastSeen = profile.lastSeen?.toDate?.();

        presenceLabel.textContent = lastSeen
          ? "Last seen " + lastSeen.toLocaleString([], {
              day: "numeric",
              month: "short",
              hour: "2-digit",
              minute: "2-digit"
            })
          : "Offline";

        presenceLabel.style.color = "#8490a2";
      }
    },

    error => {
      console.error(error);
      presenceLabel.textContent = "";
    }
  );

  const chatAvatar = document.querySelector(".chat-avatar");

  if (chatAvatar) {
    chatAvatar.innerHTML = "";

    const safePhoto = validPhotoURL(friendPhoto);

    if (safePhoto) {
      const img = document.createElement("img");

      img.src = safePhoto;
      img.alt = friendName;

      img.style.cssText =
        "width:100%;height:100%;object-fit:cover;border-radius:50%;";

      img.onerror = () => {
        chatAvatar.textContent = "👤";
      };

      chatAvatar.appendChild(img);
    } else {
      chatAvatar.textContent = "👤";
    }
  }

  $("typing").textContent = "";
  $("messages").innerHTML = "";
  $("msgInput").value = "";
  $("msgInput").placeholder = "Type a message...";

  show("chatBox");

  try {
    await setDoc(
      chatDoc(),
      {
        participants: [me.uid, friend.uid],

        participantPhones: {
          [me.uid]: me.phoneNumber || "",
          [friend.uid]: friend.phone || ""
        },

        participantNames: {
          [me.uid]: $("homeName").textContent,
          [friend.uid]: friendName
        }
      },
      { merge: true }
    );
  } catch (error) {
    console.error(error);
    $("typing").textContent = "Connection error";
    return;
  }

  if (currentChatId !== openingChatId) return;

  const messagesQuery = query(
    collection(db, "chats", currentChatId, "messages"),
    orderBy("createdAt")
  );

  unsubscribe = onSnapshot(
    messagesQuery,

    snapshot => {
      $("messages").innerHTML = "";

      snapshot.forEach(messageDoc => {
        const message = messageDoc.data();

        if (message.hiddenFor?.includes(me.uid)) return;

        const mine = message.from === me.uid;

        if (!mine && message.status !== "seen") {
          updateDoc(messageDoc.ref, {
            status: "seen"
          }).catch(error => console.error(error));
        }

        const div = document.createElement("div");
        div.className = "msg " + (mine ? "me" : "them");

        if (message.forwarded) {
          const forwardedLabel = document.createElement("small");
          forwardedLabel.textContent = "↗ Forwarded";
          forwardedLabel.style.cssText =
            "display:block;color:#8490a2;margin-bottom:5px;";
          div.appendChild(forwardedLabel);
        }

        if (message.replyTo) {
          const quote = document.createElement("small");

          quote.textContent = "↪ " + message.replyTo.text;

          quote.style.cssText = `
            display:block;
            padding:6px;
            border-left:3px solid #246bfe;
            margin-bottom:6px;
            color:#8490a2;
            overflow-wrap:anywhere;
          `;

          div.appendChild(quote);
        }

        const messageText = document.createElement("span");
        messageText.textContent = message.text || "";
        div.appendChild(messageText);

        const meta = document.createElement("small");
        meta.className = "meta";
        meta.textContent = formatTime(message.createdAt);

        if (mine) {
          const tick = document.createElement("span");

          tick.className =
            "tick" + (message.status === "seen" ? " seen" : "");

          tick.textContent =
            message.status === "seen" ? " ✓✓" : " ✓";

          meta.appendChild(tick);
        }

        div.appendChild(meta);

        div.onclick = () => {
          showMessageActions(messageDoc.id, message);
        };

        $("messages").appendChild(div);
      });

      $("messages").scrollTop = $("messages").scrollHeight;
    },

    error => {
      console.error(error);
      $("typing").textContent = "Could not load messages";
    }
  );

  unsubTyping = onSnapshot(
    chatDoc(),

    snapshot => {
      const data = snapshot.data() || {};

      $("typing").textContent =
        data["typing_" + friendUid] ? "typing..." : "";
    },

    error => console.error(error)
  );
}


/* SEND MESSAGE */

async function sendMessage() {
  if (!me || !currentChatId || !friendUid) return;

  const messageText = $("msgInput").value.trim();
  if (!messageText) return;

  const sendingChatId = currentChatId;
  const sendingFriendUid = friendUid;

  const replyData = replyToMessage
    ? {
        id: replyToMessage.id,
        text: replyToMessage.text
      }
    : null;

  $("msgSend").disabled = true;
  $("msgInput").value = "";

  clearTimeout(typingTimer);
  setTyping(false);

  try {
    await addDoc(
      collection(db, "chats", sendingChatId, "messages"),
      {
        text: messageText,
        from: me.uid,
        status: "sent",
        replyTo: replyData,
        createdAt: serverTimestamp()
      }
    );

    await setDoc(
      doc(db, "chats", sendingChatId),
      {
        participants: [me.uid, sendingFriendUid],
        lastMessage: messageText,
        lastSender: me.uid,
        lastMessageAt: serverTimestamp()
      },
      { merge: true }
    );

    if (currentChatId === sendingChatId) {
      replyToMessage = null;
      $("msgInput").placeholder = "Type a message...";
    }

  } catch (error) {
    console.error(error);

    if (currentChatId === sendingChatId) {
      $("msgInput").value = messageText;
      $("typing").textContent = "Message not sent";
    }

  } finally {
    $("msgSend").disabled = false;

    if (currentChatId === sendingChatId) {
      $("msgInput").focus();
    }
  }
}

if ($("msgSend")) {
  $("msgSend").onclick = sendMessage;
}

if ($("msgInput")) {
  $("msgInput").addEventListener("keydown", event => {
    if (event.key === "Enter") {
      event.preventDefault();
      sendMessage();
    }
  });

  $("msgInput").oninput = () => {
    if (!currentChatId) return;

    setTyping(true);
    clearTimeout(typingTimer);

    typingTimer = setTimeout(() => {
      setTyping(false);
    }, 2000);
  };
}


/* BACK FROM CHAT */

if ($("backBtn")) {
  $("backBtn").onclick = () => {
    clearTimeout(typingTimer);
    setTyping(false);

    stopChatListeners();

    currentChatId = null;
    friendUid = null;
    replyToMessage = null;

    show("homeBox");
    renderSection("Chats");
  };
}


/* RECENT CHATS */

function loadRecentChats() {
  if (!me || currentSection !== "Chats") return;

  if (unsubChats) {
    unsubChats();
    unsubChats = null;
  }

  stopRecentPresenceListeners();

  const recentQuery = query(
    collection(db, "chats"),
    where("participants", "array-contains", me.uid)
  );

  unsubChats = onSnapshot(
    recentQuery,

    async snapshot => {
      const list = $("contactList");

      if (!list || currentSection !== "Chats") return;

      stopRecentPresenceListeners();
      list.innerHTML = "";

      const chats = snapshot.docs
        .map(d => ({
          id: d.id,
          ...d.data()
        }))
        .filter(chat =>
          chat.participants &&
          chat.participants.length === 2
        )
        .sort((a, b) => {
          return (b.lastMessageAt?.toMillis?.() || 0) -
            (a.lastMessageAt?.toMillis?.() || 0);
        });

      if (!chats.length) {
        const empty = document.createElement("p");
        empty.className = "note";
        empty.textContent =
          "No conversations yet. Find friends to start chatting.";

        list.appendChild(empty);
        return;
      }

      const heading = document.createElement("div");
      heading.className = "section";
      heading.textContent = "Recent conversations";
      list.appendChild(heading);

      for (const chat of chats) {
        if (currentSection !== "Chats") return;

        const otherUid = chat.participants.find(
          uid => uid !== me.uid
        );

        if (!otherUid) continue;

        let phone = chat.participantPhones?.[otherUid] || "";

        let name =
          chat.participantNames?.[otherUid] ||
          phone ||
          "MitraChat friend";

        let photoURL = "";

        try {
          const profileSnap = await getDoc(doc(db, "users", otherUid));

          if (profileSnap.exists()) {
            const profile = profileSnap.data();

            name = profile.displayName || name;
            phone = profile.phone || phone;
            photoURL = profile.photoURL || "";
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

        const onlineDot = document.createElement("span");

        onlineDot.style.cssText = `
          position:absolute;
          right:0;
          bottom:0;
          width:12px;
          height:12px;
          border-radius:50%;
          background:#16a765;
          border:2px solid white;
          display:none;
        `;

        avatar.appendChild(onlineDot);

        const presenceUnsubscribe = onSnapshot(
          doc(db, "users", otherUid),

          profileSnap => {
            const profile = profileSnap.data() || {};

            onlineDot.style.display =
              profile.online === true ? "block" : "none";
          },

          error => console.error(error)
        );

        recentPresenceUnsubs.push(presenceUnsubscribe);

        const info = document.createElement("div");
        info.className = "info";

        const title = document.createElement("b");
        title.textContent = name;

        const number = document.createElement("small");
        number.textContent = phone || "Number unavailable";

        const preview = document.createElement("small");
        preview.textContent =
          chat.lastMessage || "Start a conversation";

        const time = document.createElement("small");
        time.textContent = formatTime(chat.lastMessageAt);

        info.append(title, number, preview, time);
        row.append(avatar, info);

        row.onclick = () => {
          openChat({
            uid: otherUid,
            phone,
            displayName: name,
            photoURL
          });
        };

        list.appendChild(row);
      }

      applyChatSearch();
    },

    error => {
      console.error(error);
      showHomeMessage("Chat list error: " + error.message);
    }
  );
}


/* CHAT SEARCH */

const chatSearch = document.querySelector(".wa-search input");

function applyChatSearch() {
  if (!chatSearch) return;

  const value = chatSearch.value.trim().toLowerCase();

  document.querySelectorAll("#contactList .contact").forEach(row => {
    const text = row.dataset.search || row.textContent.toLowerCase();

    row.style.display = text.includes(value) ? "flex" : "none";
  });
}

if (chatSearch) {
  chatSearch.addEventListener("input", applyChatSearch);
}


/* INVITE */

function inviteText() {
  return "Hey! Join me on MitraChat: " +
    location.href.split("#")[0];
}

async function shareInvite() {
  const text = inviteText();

  if (navigator.share) {
    try {
      await navigator.share({
        title: "MitraChat",
        text
      });
    } catch (error) {
      if (error.name !== "AbortError") {
        showHomeMessage("Sharing failed.");
      }
    }
  } else {
    try {
      await navigator.clipboard.writeText(text);
      showHomeMessage("Invite link copied successfully.");
    } catch (error) {
      showHomeMessage("Could not share the invite link.");
    }
  }
}

if ($("inviteBtn")) {
  $("inviteBtn").onclick = shareInvite;
}

function inviteBySms(number) {
  location.href =
    "sms:" + number +
    "?body=" + encodeURIComponent(inviteText());
}


/* PHONE NORMALIZATION */

function normalize(number) {
  let value = number.replace(/[^\d+]/g, "");

  if (value.startsWith("+")) return value;

  if (value.startsWith("00")) {
    return "+" + value.slice(2);
  }

  if (value.startsWith("0")) {
    value = value.slice(1);
  }

  if (value.length === 10) return "+91" + value;

  if (value.length === 12 && value.startsWith("91")) {
    return "+" + value;
  }

  return null;
}


/* CONTACT ROW */

function addRow(
  parent,
  name,
  phone,
  onTap,
  inviteNumber,
  photoURL = ""
) {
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


/* FIND FRIENDS */

if ($("contactsBtn")) {
  $("contactsBtn").onclick = async () => {
    if (contactsPickerBusy) {
      showHomeMessage("Contacts already opening. Please wait.");
      return;
    }

    if (
      !navigator.contacts ||
      typeof navigator.contacts.select !== "function"
    ) {
      showHomeMessage(
        "Contacts feature supported nahi hai. Android Chrome mein try karo."
      );
      return;
    }

    contactsPickerBusy = true;
    $("contactsBtn").disabled = true;

    try {
      showHomeMessage("Opening contacts...");

      const picked = await navigator.contacts.select(
        ["name", "tel"],
        { multiple: true }
      );

      if (!picked?.length) {
        showHomeMessage("No contacts selected.");
        return;
      }

      const names = {};

      picked.forEach(contact => {
        (contact.tel || []).forEach(number => {
          const phone = normalize(number);

          if (phone && phone !== me.phoneNumber) {
            names[phone] =
              (contact.name && contact.name[0]) || phone;
          }
        });
      });

      const numbers = Object.keys(names);

      if (!numbers.length) {
        showHomeMessage("No valid phone numbers found.");
        return;
      }

      showHomeMessage("Checking MitraChat users...");

      const onApp = new Set();
      const members = [];

      for (let i = 0; i < numbers.length; i += 10) {
        const chunk = numbers.slice(i, i + 10);

        const result = await getDocs(
          query(
            collection(db, "users"),
            where("phone", "in", chunk)
          )
        );

        result.forEach(d => {
          const user = d.data();

          if (user.uid !== me.uid && user.phone) {
            onApp.add(user.phone);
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
          addRow(
            list,
            user.displayName || names[user.phone] || user.phone,
            user.phone,
            () => openChat(user),
            null,
            user.photoURL || ""
          );
        });
      }

      const others = numbers.filter(number => !onApp.has(number));

      if (others.length) {
        const heading = document.createElement("div");
        heading.className = "section";
        heading.textContent = "Invite to MitraChat";
        list.appendChild(heading);

        others.forEach(number => {
          addRow(list, names[number], number, null, number);
        });
      }

      showHomeMessage(
        members.length + " friend(s) found on MitraChat."
      );

      applyChatSearch();

    } catch (error) {
      console.error(error);

      showHomeMessage(
        error.message?.includes("already in use")
          ? "Contacts are already opening. Wait a moment and try again."
          : "Contacts error: " + error.message
      );

    } finally {
      contactsPickerBusy = false;
      $("contactsBtn").disabled = false;
    }
  };
}


/* PROFILE PHOTO INPUT */

function setupProfilePhoto() {
  if ($("photoURL")) return;

  const aboutField = $("about");
  if (!aboutField) return;

  const wrapper = document.createElement("div");

  wrapper.style.cssText = "margin:15px 0;";

  wrapper.innerHTML = `
    <label style="
      display:block;
      margin-bottom:8px;
      font-weight:600;
      color:#17243b;
    ">Profile Photo URL</label>

    <input
      id="photoURL"
      type="url"
      placeholder="https://example.com/photo.jpg"
      style="
        width:100%;
        padding:13px;
        border:1px solid #dce5f2;
        border-radius:12px;
        box-sizing:border-box;
      "
    >

    <img
      id="photoPreview"
      alt="Profile preview"
      style="
        width:85px;
        height:85px;
        object-fit:cover;
        border-radius:50%;
        margin-top:12px;
        display:none;
      "
    >
  `;

  aboutField.insertAdjacentElement("afterend", wrapper);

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

  $("profilePhone").textContent = me.phoneNumber || "";

  const profileAvatar = $("profileAvatar");

  if (profileAvatar) {
    profileAvatar.innerHTML = "";

    const photo = validPhotoURL(myProfile.photoURL);

    if (photo) {
      const img = document.createElement("img");

      img.src = photo;
      img.alt = "My profile";

      img.style.cssText =
        "width:100%;height:100%;object-fit:cover;border-radius:50%;";

      img.onerror = () => {
        profileAvatar.textContent = "👤";
      };

      profileAvatar.appendChild(img);
    } else {
      profileAvatar.textContent = "👤";
    }
  }

  $("profileMsg").textContent = "";
  $("displayName").value = myProfile.displayName || "";
  $("about").value = myProfile.about || "";
  $("photoURL").value = myProfile.photoURL || "";

  $("photoURL").dispatchEvent(new Event("input"));

  show("profileBox");
}

if ($("profileBtn")) {
  $("profileBtn").onclick = openProfile;
}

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
    const photoURL = $("photoURL")?.value.trim() || "";

    if (!name) {
      $("profileMsg").textContent = "Please enter your name.";
      return;
    }

    if (photoURL && !validPhotoURL(photoURL)) {
      $("profileMsg").textContent =
        "Please enter a valid HTTPS photo URL.";
      return;
    }

    try {
      $("saveProfileBtn").disabled = true;
      $("profileMsg").textContent = "Saving profile...";

      const updatedProfile = {
        uid: me.uid,
        phone: me.phoneNumber || "",
        displayName: name,
        about,
        photoURL: photoURL ? validPhotoURL(photoURL) : "",
        updatedAt: serverTimestamp()
      };

      await setDoc(
        doc(db, "users", me.uid),
        updatedProfile,
        { merge: true }
      );

      myProfile = {
        ...myProfile,
        ...updatedProfile
      };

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


/* BOTTOM PROFILE */

if ($("bottomProfileBtn")) {
  $("bottomProfileBtn").onclick = openProfile;
}


/* NEW CHAT BUTTON */

if ($("newChatBtn")) {
  $("newChatBtn").onclick = () => {
    $("contactsBtn").click();
  };
}


/* HEADER SEARCH */

const headerSearchButton =
  document.querySelector(".wa-header-actions .header-icon");

if (headerSearchButton) {
  headerSearchButton.onclick = () => {
    renderSection("Chats");

    if (chatSearch) {
      chatSearch.focus();

      chatSearch.scrollIntoView({
        behavior: "smooth",
        block: "center"
      });
    }
  };
}


/* NAVIGATION BUTTONS */

function handleNavigation(button) {
  if (button.id === "bottomProfileBtn") {
    openProfile();
    return;
  }

  const label = (
    button.querySelector("small")?.textContent ||
    button.textContent
  ).trim();

  if (
    ["Chats", "Updates", "Communities", "Calls"].includes(label)
  ) {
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


/* HEADER MORE BUTTON */

const headerButtons = document.querySelectorAll(
  ".wa-header-actions .header-icon"
);

if (headerButtons.length > 1) {
  headerButtons[1].onclick = () => {
    showHomeMessage("More options coming soon.");
  };
}
