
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
  updateDoc,
  collection,
  query,
  where,
  getDocs,
  addDoc,
  orderBy,
  onSnapshot,
  serverTimestamp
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

let confirmation;
let unsubscribe;
let unsubTyping;
let unsubChats;
let typingTimer;
let currentChatId;
let friendUid;
let me;


/* SCREEN CONTROL */

function show(which) {
  ["loginBox", "homeBox", "chatBox"].forEach(id => {
    $(id).style.display =
      id === which
        ? (id === "chatBox" ? "flex" : "block")
        : "none";
  });
}


/* RECAPTCHA */

window.rv = new RecaptchaVerifier(
  auth,
  "recaptcha",
  { size: "invisible" }
);


/* LOGIN */

$("sendBtn").onclick = async () => {
  const phone = $("phone").value.trim();

  if (!phone) {
    $("msg").textContent = "Enter your phone number.";
    return;
  }

  try {
    $("sendBtn").disabled = true;
    $("msg").textContent = "Sending OTP...";

    confirmation = await signInWithPhoneNumber(
      auth,
      phone,
      window.rv
    );

    $("otp").style.display = "block";
    $("verifyBtn").style.display = "block";
    $("msg").textContent = "OTP sent successfully.";

  } catch (error) {
    $("msg").textContent = error.message;
  } finally {
    $("sendBtn").disabled = false;
  }
};


$("verifyBtn").onclick = async () => {
  try {
    $("msg").textContent = "Verifying OTP...";

    await confirmation.confirm(
      $("otp").value.trim()
    );

    $("msg").textContent = "Login successful.";

  } catch (error) {
    $("msg").textContent = "OTP error: " + error.message;
  }
};


$("logoutBtn").onclick = async () => {
  try {
    await signOut(auth);
  } catch (error) {
    $("homeMsg").textContent = error.message;
  }
};


/* AUTH STATE */

onAuthStateChanged(auth, async user => {
  me = user;

  if (user) {
    $("myNum").textContent = user.phoneNumber || "";
    show("homeBox");
    loadRecentChats();
  } else {
    if (unsubscribe) unsubscribe();
    if (unsubTyping) unsubTyping();
    if (unsubChats) unsubChats();

    show("loginBox");
  }
});


/* CHAT HELPERS */

const chatDoc = () =>
  doc(db, "chats", currentChatId);


function stopChatListeners() {
  if (unsubscribe) unsubscribe();
  if (unsubTyping) unsubTyping();

  unsubscribe = null;
  unsubTyping = null;
}


function setTyping(flag) {
  if (!me || !currentChatId) return;

  setDoc(
    chatDoc(),
    { ["typing_" + me.uid]: flag },
    { merge: true }
  ).catch(() => {});
}


function formatTime(timestamp) {
  if (!timestamp || !timestamp.toDate) return "";

  return timestamp.toDate().toLocaleTimeString(
    [],
    {
      hour: "2-digit",
      minute: "2-digit"
    }
  );
}


/* OPEN CHAT */

async function openChat(friend) {
  if (!me || !friend.uid) return;

  stopChatListeners();

  $("homeMsg").textContent = "";

  friendUid = friend.uid;

  currentChatId = [
    me.uid,
    friend.uid
  ].sort().join("_");

  $("chatWith").textContent =
    friend.phone || "Friend";

  $("typing").textContent = "";
  $("messages").innerHTML = "";

  show("chatBox");

  try {
    await setDoc(
      chatDoc(),
      {
        participants: [me.uid, friend.uid],
        participantPhones: {
          [me.uid]: me.phoneNumber || "",
          [friend.uid]: friend.phone || ""
        }
      },
      { merge: true }
    );
  } catch (error) {
    $("typing").textContent = "Connection error";
    console.error(error);
  }

  const messagesQuery = query(
    collection(db, "chats", currentChatId, "messages"),
    orderBy("createdAt")
  );

  let seeded = false;

  unsubscribe = onSnapshot(
    messagesQuery,
    async snapshot => {

      $("messages").innerHTML = "";

      snapshot.forEach(messageDoc => {
        const message = messageDoc.data();
        const mine = message.from === me.uid;

        if (!mine && message.status !== "seen") {
          updateDoc(messageDoc.ref, {
            status: "seen"
          }).catch(() => {});
        }

        const div = document.createElement("div");

        div.className =
          "msg " + (mine ? "me" : "them");

        const text = document.createElement("span");
        text.textContent = message.text || "";

        div.appendChild(text);

        const meta = document.createElement("small");
        meta.className = "meta";

        meta.textContent = formatTime(message.createdAt);

        if (mine) {
          const tick = document.createElement("span");

          tick.className =
            "tick" +
            (message.status === "seen" ? " seen" : "");

          tick.textContent =
            message.status === "seen" ? " ✓✓" : " ✓";

          meta.appendChild(tick);
        }

        div.appendChild(meta);

        $("messages").appendChild(div);
      });

      $("messages").scrollTop =
        $("messages").scrollHeight;

      // Add metadata to older conversations
      // so they can appear in the recent chat list.

      if (!seeded && snapshot.docs.length) {
        seeded = true;

        const last = snapshot.docs[snapshot.docs.length - 1].data();

        setDoc(
          chatDoc(),
          {
            participants: [me.uid, friendUid],
            participantPhones: {
              [me.uid]: me.phoneNumber || "",
              [friendUid]: friend.phone || ""
            },
            lastMessage: last.text || "",
            lastSender: last.from || "",
            lastMessageAt: last.createdAt || serverTimestamp()
          },
          { merge: true }
        ).catch(console.error);
      }
    },
    error => {
      $("typing").textContent = "Could not load messages";
      console.error(error);
    }
  );


  /* TYPING STATUS */

  unsubTyping = onSnapshot(
    chatDoc(),
    snapshot => {
      const data = snapshot.data() || {};

      $("typing").textContent =
        data["typing_" + friendUid]
          ? "typing..."
          : "";
    }
  );
}


/* SEND MESSAGE */

async function sendMessage() {
  if (!me || !currentChatId) return;

  const text = $("msgInput").value.trim();

  if (!text) return;

  $("msgInput").value = "";

  clearTimeout(typingTimer);
  setTyping(false);

  try {
    await addDoc(
      collection(db, "chats", currentChatId, "messages"),
      {
        text,
        from: me.uid,
        status: "sent",
        createdAt: serverTimestamp()
      }
    );

    await setDoc(
      chatDoc(),
      {
        participants: [me.uid, friendUid],
        lastMessage: text,
        lastSender: me.uid,
        lastMessageAt: serverTimestamp()
      },
      { merge: true }
    );

  } catch (error) {
    $("homeMsg").textContent =
      "Message error: " + error.message;
  }
}


$("msgSend").onclick = sendMessage;

$("msgInput").addEventListener("keydown", event => {
  if (event.key === "Enter") {
    event.preventDefault();
    sendMessage();
  }
});


/* TYPING INDICATOR */

$("msgInput").oninput = () => {
  setTyping(true);

  clearTimeout(typingTimer);

  typingTimer = setTimeout(() => {
    setTyping(false);
  }, 2000);
};


/* BACK BUTTON */

$("backBtn").onclick = () => {
  stopChatListeners();

  clearTimeout(typingTimer);
  setTyping(false);

  show("homeBox");
};


/* RECENT CHATS */

function loadRecentChats() {
  if (unsubChats) unsubChats();

  const recentQuery = query(
    collection(db, "chats"),
    where("participants", "array-contains", me.uid)
  );

  unsubChats = onSnapshot(
    recentQuery,
    snapshot => {
      const list = $("contactList");

      list.innerHTML = "";

      const chats = snapshot.docs
        .map(d => ({
          id: d.id,
          ...d.data()
        }))
        .filter(c => c.participants?.length === 2)
        .sort((a, b) => {
          const at = a.lastMessageAt?.toMillis?.() || 0;
          const bt = b.lastMessageAt?.toMillis?.() || 0;
          return bt - at;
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

      chats.forEach(chat => {
        const otherUid = chat.participants.find(
          uid => uid !== me.uid
        );

        if (!otherUid) return;

        const phone =
          chat.participantPhones?.[otherUid] ||
          "MitraChat friend";

        const row = document.createElement("div");
        row.className = "contact";

        const avatar = document.createElement("div");
        avatar.className = "avatar";
        avatar.textContent = "👤";

        const info = document.createElement("div");
        info.className = "info";

        const name = document.createElement("b");
        name.textContent = phone;

        const preview = document.createElement("small");
        preview.textContent =
          chat.lastMessage || "Start a conversation";

        const time = document.createElement("small");
        time.textContent = formatTime(chat.lastMessageAt);

        info.append(name, preview, time);
        row.append(avatar, info);

        row.onclick = () => {
          openChat({
            uid: otherUid,
            phone
          });
        };

        list.appendChild(row);
      });
    },
    error => {
      $("homeMsg").textContent =
        "Chat list error: " + error.message;
    }
  );
}


/* INVITE */

const inviteText = () =>
  "Hey! Join me on MitraChat: " +
  location.href.split("#")[0];


async function shareInvite() {
  if (navigator.share) {
    try {
      await navigator.share({
        title: "MitraChat",
        text: inviteText()
      });
    } catch (error) {}
  } else {
    try {
      await navigator.clipboard.writeText(inviteText());

      $("homeMsg").textContent =
        "Invite link copied successfully.";
    } catch (error) {
      $("homeMsg").textContent =
        "Could not share the invite link.";
    }
  }
}


$("inviteBtn").onclick = shareInvite;


function inviteBySms(number) {
  location.href =
    "sms:" + number +
    "?body=" + encodeURIComponent(inviteText());
}


/* CONTACTS */

function normalize(number) {
  let x = number.replace(/[^\d+]/g, "");

  if (x.startsWith("+")) return x;

  if (x.startsWith("00")) {
    return "+" + x.slice(2);
  }

  if (x.startsWith("0")) {
    x = x.slice(1);
  }

  if (x.length === 10) return "+91" + x;

  if (x.length === 12 && x.startsWith("91")) {
    return "+" + x;
  }

  return null;
}


function addRow(parent, name, phone, onTap, inviteNumber) {
  const row = document.createElement("div");
  row.className = "contact";

  const avatar = document.createElement("div");
  avatar.className = "avatar";
  avatar.textContent = "👤";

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

    button.onclick = () => inviteBySms(inviteNumber);

    row.appendChild(button);
  } else {
    row.onclick = onTap;
  }

  parent.appendChild(row);
}


/* FIND FRIENDS */

$("contactsBtn").onclick = async () => {
  const list = $("contactList");

  if (
    !("contacts" in navigator) ||
    !("ContactsManager" in window)
  ) {
    $("homeMsg").textContent =
      "Contacts not supported. Try Chrome on Android.";
    return;
  }

  try {
    const picked = await navigator.contacts.select(
      ["name", "tel"],
      { multiple: true }
    );

    if (!picked.length) return;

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

    $("homeMsg").textContent = "Checking contacts...";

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

        onApp.add(user.phone);
        members.push(user);
      });
    }

    list.innerHTML = "";

    if (members.length) {
      const heading = document.createElement("div");

      heading.className = "section";
      heading.textContent = "On MitraChat";

      list.appendChild(heading);

      members.forEach(user => {
        if (user.uid === me.uid) return;

        addRow(
          list,
          names[user.phone],
          user.phone,
          () => openChat(user)
        );
      });
    }

    const others = numbers.filter(n => !onApp.has(n));

    if (others.length) {
      const heading = document.createElement("div");

      heading.className = "section";
      heading.textContent = "Invite to MitraChat";

      list.appendChild(heading);

      others.forEach(number => {
        addRow(
          list,
          names[number],
          number,
          null,
          number
        );
      });
    }

    $("homeMsg").textContent =
      members.length + " friend(s) on MitraChat";

  } catch (error) {
    $("homeMsg").textContent =
      "Contacts error: " + error.message;
  }
};
      
