// firebase-config.js

// 🔴 IMPORTANT 🔴
// PASTE YOUR FIREBASE CONFIGURATION OBJECT HERE:
const firebaseConfig = {
    apiKey: "YOUR_API_KEY",
    authDomain: "YOUR_PROJECT_ID.firebaseapp.com",
    projectId: "YOUR_PROJECT_ID",
    storageBucket: "YOUR_PROJECT_ID.appspot.com",
    messagingSenderId: "YOUR_MESSAGING_SENDER_ID",
    appId: "YOUR_APP_ID"
};

// Initialize Firebase
try {
    firebase.initializeApp(firebaseConfig);
} catch (e) {
    console.error("Firebase Initialization Error. Did you replace the config?", e);
}

const auth = firebase.auth();
const db = firebase.firestore();

let currentUser = null;

const loginBtn = document.getElementById('login-btn');
const logoutBtn = document.getElementById('logout-btn');
const userInfo = document.getElementById('user-info');
const userAvatar = document.getElementById('user-avatar');
const cloudStatus = document.getElementById('cloud-status');

// Sign in with Google
loginBtn.addEventListener('click', () => {
    if (firebaseConfig.apiKey === "YOUR_API_KEY") {
        alert("You must replace the placeholder firebaseConfig in firebase-config.js first!");
        return;
    }
    const provider = new firebase.auth.GoogleAuthProvider();
    auth.signInWithPopup(provider).catch(error => {
        console.error("Login failed", error);
        alert("Login failed: " + error.message);
    });
});

// Logout
logoutBtn.addEventListener('click', () => {
    auth.signOut();
});

// Listen to Auth State
auth.onAuthStateChanged((user) => {
    if (user) {
        currentUser = user;
        loginBtn.classList.add('hidden');
        userInfo.classList.remove('hidden');
        userAvatar.src = user.photoURL || '';
        
        cloudStatus.innerText = "☁️ Synced";
        cloudStatus.classList.remove('disconnected');
        cloudStatus.classList.add('connected');
        
        syncAllData();
    } else {
        currentUser = null;
        loginBtn.classList.remove('hidden');
        userInfo.classList.add('hidden');
        
        cloudStatus.innerText = "☁️ Offline";
        cloudStatus.classList.remove('connected');
        cloudStatus.classList.add('disconnected');
    }
});

// Push singular updates immediately as they happen
window.pushDateToCloud = async (dateKey, count) => {
    if (!currentUser || firebaseConfig.apiKey === "YOUR_API_KEY") return;
    
    try {
        const userRef = db.collection('users').doc(currentUser.uid).collection('counts').doc(dateKey);
        await userRef.set({
            count: count,
            timestamp: firebase.firestore.FieldValue.serverTimestamp()
        }, { merge: true });
        
        cloudStatus.innerText = "☁️ Synced";
        cloudStatus.style.color = "#4CAF50"; 
        
    } catch (e) {
        console.error("Cloud push failed:", e);
        cloudStatus.innerText = "☁️ Sync Error";
        cloudStatus.style.color = "#FF5252";
    }
};

// Two-way synchronization on login/refresh
const syncAllData = async () => {
    if (!currentUser) return;
    
    cloudStatus.innerText = "☁️ Syncing...";
    
    try {
        // 1. Fetch Cloud Data
        const snapshot = await db.collection('users').doc(currentUser.uid).collection('counts').get();
        let cloudData = {};
        snapshot.forEach(doc => {
            cloudData[doc.id] = doc.data().count;
        });
        
        // 2. Fetch Local Data
        let localData = JSON.parse(localStorage.getItem('naamjap_data')) || {};
        
        // 3. Merge: Retain largest number (preserves local offline chants over stale cloud counts)
        let localUpdated = false;
        
        for (let dateKey in cloudData) {
            if (!localData[dateKey] || cloudData[dateKey] > localData[dateKey]) {
                localData[dateKey] = cloudData[dateKey];
                localUpdated = true;
            }
        }
        
        // 4. Push local changes back up
        for (let dateKey in localData) {
            if (!cloudData[dateKey] || localData[dateKey] > cloudData[dateKey]) {
                await window.pushDateToCloud(dateKey, localData[dateKey]);
            }
        }
        
        // 5. Trigger Main App Re-render if Local Storage was updated by Cloud
        if (localUpdated) {
            localStorage.setItem('naamjap_data', JSON.stringify(localData));
            if (window.forceAppRender) {
                window.forceAppRender();
            }
        }
        
        cloudStatus.innerText = "☁️ Synced";
    } catch (e) {
        console.error("Full sync failed:", e);
        cloudStatus.innerText = "☁️ Sync Error";
    }
};
