
const {
    app,
    BrowserWindow,
    WebContentsView,
    ipcMain,
    session,
    shell
} = require("electron");

const fs = require("fs");
const path = require("path");

let win;
let tabs = [];
let activeTab = null;
let activeViewHidden = false;
let nextTabId = 1;

let downloads = [];
let activeDownloads = new Map();
let nextDownloadId = 1;

const TOOLBAR_HEIGHT = 97;
const SIDEBAR_WIDTH = 68;
const MAX_HISTORY_ITEMS = 1000;

let settings = {
    homepage: "leviathan://home",
    searchEngine: "DuckDuckGo",
    theme: "Dark",
    doNotTrack: true
};

/* FILE STORAGE */

function dataFile(name) {
    return path.join(app.getPath("userData"), name);
}

function readData(name, fallback) {
    try {
        const file = dataFile(name);
        if (!fs.existsSync(file)) return fallback;
        return JSON.parse(fs.readFileSync(file, "utf8"));
    } catch (error) {
        console.error("File read error:", error);
        return fallback;
    }
}

function writeData(name, data) {
    try {
        fs.writeFileSync(
            dataFile(name),
            JSON.stringify(data, null, 2),
            "utf8"
        );
        return true;
    } catch (error) {
        console.error("File save error:", error);
        return false;
    }
}

/* SETTINGS */

function loadSettings() {
    const saved = readData("settings.json", {});

    settings = {
        homepage: "leviathan://home",
        searchEngine: ["Google", "Bing", "DuckDuckGo"].includes(saved.searchEngine)
            ? saved.searchEngine : "DuckDuckGo",
        theme: ["Dark", "Light"].includes(saved.theme)
            ? saved.theme : "Dark",
        doNotTrack: saved.doNotTrack !== false
    };
}

function getSettings() {
    return { ...settings };
}

function saveSettings(data) {
    if (!data || typeof data !== "object") {
        throw new Error("Invalid settings.");
    }

    settings = {
        homepage: "leviathan://home",
        searchEngine: ["Google", "Bing", "DuckDuckGo"].includes(data.searchEngine)
            ? data.searchEngine : settings.searchEngine,
        theme: ["Dark", "Light"].includes(data.theme)
            ? data.theme : settings.theme,
        doNotTrack: data.doNotTrack !== false
    };

    if (!writeData("settings.json", settings)) {
        throw new Error("Could not save settings.");
    }

    return getSettings();
}

function getSearchUrl(query) {
    const encoded = encodeURIComponent(query);

    if (settings.searchEngine === "Google") {
        return `https://www.google.com/search?q=${encoded}`;
    }

    if (settings.searchEngine === "Bing") {
        return `https://www.bing.com/search?q=${encoded}`;
    }

    return `https://duckduckgo.com/?q=${encoded}`;
}

/* PRIVACY */

function setupPrivacy() {
    session.defaultSession.webRequest.onBeforeSendHeaders(
        (details, callback) => {
            const headers = { ...details.requestHeaders };

            if (settings.doNotTrack) {
                headers.DNT = "1";
            } else {
                delete headers.DNT;
            }

            callback({ requestHeaders: headers });
        }
    );
}

/* BOOKMARKS */

function getBookmarks() {
    return readData("bookmarks.json", []);
}

function saveBookmarks(items) {
    if (!writeData("bookmarks.json", items)) {
        throw new Error("Could not save bookmarks.");
    }

    return items;
}

/* SIDEBAR SHORTCUTS */

function getSidebarShortcuts() {
    return readData("sidebar-shortcuts.json", []);
}

function saveSidebarShortcuts(items) {
    if (!writeData("sidebar-shortcuts.json", items)) {
        throw new Error("Could not save sidebar shortcuts.");
    }

    return items;
}

function validateShortcut(shortcut) {
    if (!shortcut || typeof shortcut !== "object") {
        throw new Error("Invalid shortcut.");
    }

    const name = String(shortcut.name || "").trim();
    let url = String(shortcut.url || "").trim();

    if (!name || !url) {
        throw new Error("Name and URL are required.");
    }

    if (!/^https?:\/\//i.test(url)) {
        url = "https://" + url;
    }

    let parsed;

    try {
        parsed = new URL(url);
    } catch {
        throw new Error("Invalid URL.");
    }

    if (!["http:", "https:"].includes(parsed.protocol)) {
        throw new Error("Only HTTP and HTTPS URLs are allowed.");
    }

    return {
        name: name.slice(0, 40),
        url: parsed.href
    };
}

ipcMain.handle("get-sidebar-shortcuts", () => {
    return getSidebarShortcuts();
});

ipcMain.handle("add-sidebar-shortcut", (_, shortcut) => {
    const valid = validateShortcut(shortcut);
    const items = getSidebarShortcuts();

    const item = {
        id: Date.now() + Math.random(),
        name: valid.name,
        url: valid.url
    };

    items.push(item);

    return saveSidebarShortcuts(items);
});

ipcMain.handle("delete-sidebar-shortcut", (_, id) => {
    const items = getSidebarShortcuts().filter(
        item => item.id !== id
    );

    return saveSidebarShortcuts(items);
});

/* HISTORY */

function getHistory() {
    return readData("history.json", []);
}

function recordHistory(tab, url) {
    if (!url || !/^https?:\/\//i.test(url)) return;
    if (tab.lastHistoryUrl === url) return;

    const history = getHistory();

    history.unshift({
        id: Date.now() + Math.random(),
        title: tab.view.webContents.getTitle() || url,
        url,
        visitedAt: new Date().toISOString()
    });

    if (history.length > MAX_HISTORY_ITEMS) {
        history.length = MAX_HISTORY_ITEMS;
    }

    tab.lastHistoryUrl = url;
    writeData("history.json", history);
}

/* DOWNLOADS */

function getDownloads() {
    return downloads;
}

function sendDownloads() {
    sendToUI("downloads-updated", downloads);
}

function setupDownloads() {
    session.defaultSession.on("will-download", (event, item) => {
        const id = nextDownloadId++;

        const download = {
            id,
            filename: item.getFilename(),
            url: item.getURL(),
            savePath: item.getSavePath(),
            receivedBytes: 0,
            totalBytes: item.getTotalBytes(),
            progress: 0,
            status: "Downloading"
        };

        downloads.unshift(download);
        activeDownloads.set(id, item);

        writeData("downloads.json", downloads);
        sendDownloads();

        item.on("updated", () => {
            download.filename = item.getFilename();
            download.savePath = item.getSavePath();
            download.receivedBytes = item.getReceivedBytes();
            download.totalBytes = item.getTotalBytes();

            download.progress = download.totalBytes > 0
                ? Math.round(
                    download.receivedBytes /
                    download.totalBytes * 100
                )
                : 0;

            download.status = item.isPaused()
                ? "Paused"
                : "Downloading";

            sendDownloads();
        });

        item.once("done", (event, state) => {
            activeDownloads.delete(id);

            download.filename = item.getFilename();
            download.savePath = item.getSavePath();

            download.status = state === "completed"
                ? "Completed"
                : state === "cancelled"
                    ? "Cancelled"
                    : "Failed";

            if (state === "completed") {
                download.progress = 100;
            }

            writeData("downloads.json", downloads);
            sendDownloads();
        });
    });
}

/* TAB HELPERS */

function sendToUI(channel, data) {
    if (
        win &&
        !win.isDestroyed() &&
        !win.webContents.isDestroyed()
    ) {
        win.webContents.send(channel, data);
    }
}

function sendTabList() {
    sendToUI("tabs-updated", {
        tabs: tabs.map(tab => ({
            id: tab.id,
            title: tab.title,
            url: tab.url
        })),
        activeTabId: activeTab ? activeTab.id : null
    });
}

function sendActiveTabInfo(tab) {
    if (!tab) return;

    sendToUI("active-tab-info", {
        id: tab.id,
        title: tab.title,
        url: tab.url,
        isSettings: false
    });
}

function getViewBounds(tab) {
    if (!win || !tab || tab.url === "about:blank") {
        return {
            x: SIDEBAR_WIDTH,
            y: TOOLBAR_HEIGHT,
            width: 0,
            height: 0
        };
    }

    const bounds = win.getContentBounds();

    return {
        x: SIDEBAR_WIDTH,
        y: TOOLBAR_HEIGHT,
        width: Math.max(0, bounds.width - SIDEBAR_WIDTH),
        height: Math.max(0, bounds.height - TOOLBAR_HEIGHT)
    };
}

function resizeActiveTab() {
    if (
        activeTab &&
        !activeTab.view.webContents.isDestroyed()
    ) {
        if (activeViewHidden) {
            activeTab.view.setBounds({
                x: SIDEBAR_WIDTH,
                y: TOOLBAR_HEIGHT,
                width: 0,
                height: 0
            });
        } else {
            activeTab.view.setBounds(getViewBounds(activeTab));
        }
    }
}

function switchTab(id) {
    const tab = tabs.find(item => item.id === id);
    if (!tab) return false;

    if (activeTab && activeTab !== tab) {
        activeTab.view.setBounds({
            x: 0,
            y: TOOLBAR_HEIGHT,
            width: 0,
            height: 0
        });
    }

    activeTab = tab;

    resizeActiveTab();

    sendToUI("active-tab", id);
    sendActiveTabInfo(tab);
    sendTabList();

    return true;
}

/* CREATE TAB */

function createTab(url = "about:blank") {
    if (!win || win.isDestroyed()) return null;

    const id = nextTabId++;

    const view = new WebContentsView({
        webPreferences: {
            contextIsolation: true,
            nodeIntegration: false,
            sandbox: true
        }
    });

    const tab = {
        id,
        view,
        url,
        title: "New Tab",
        lastHistoryUrl: null
    };

    win.contentView.addChildView(view);
    tabs.push(tab);

    view.webContents.on("page-title-updated", (event, title) => {
        event.preventDefault();

        tab.title = title || "New Tab";

        sendToUI("tab-title", {
            id,
            title: tab.title
        });

        sendTabList();
    });

    view.webContents.on("did-navigate", (event, newUrl) => {
        tab.url = newUrl;

        sendToUI("url-changed", {
            id,
            url: newUrl
        });

        recordHistory(tab, newUrl);

        if (activeTab === tab) {
            sendActiveTabInfo(tab);
        }

        sendTabList();
        resizeActiveTab();
    });

    view.webContents.on("did-navigate-in-page", (event, newUrl) => {
        tab.url = newUrl;

        sendToUI("url-changed", {
            id,
            url: newUrl
        });

        if (activeTab === tab) {
            sendActiveTabInfo(tab);
        }

        sendTabList();
    });

    view.webContents.on("render-process-gone", () => {
        console.error("Tab renderer crashed:", id);
    });

    switchTab(id);

    if (url !== "about:blank") {
        view.webContents.loadURL(url).catch(console.error);
    }

    return id;
}

/* CLOSE TAB */

function closeTab(id) {
    const index = tabs.findIndex(tab => tab.id === id);
    if (index === -1) return false;

    const tab = tabs[index];
    const wasActive = activeTab === tab;

    if (wasActive) {
        activeTab = null;
    }

    win.contentView.removeChildView(tab.view);
    tab.view.webContents.destroy();
    tabs.splice(index, 1);

    if (tabs.length === 0) {
        createTab();
    } else if (wasActive) {
        const next = tabs[Math.max(0, index - 1)];
        switchTab(next.id);
    } else {
        sendTabList();
    }

    return true;
}

/* NAVIGATION */

function navigate(url) {
    if (!activeTab || !url) return;

    activeViewHidden =false;

    let target = String(url).trim();
    if (!target) return;

    if (!/^https?:\/\//i.test(target)) {
        if (
            /^[\w-]+\.[a-z]{2,}([/?#].*)?$/i.test(target) &&
            !target.includes(" ")
        ) {
            target = "https://" + target;
        } else {
            target = getSearchUrl(target);
        }
    }

    activeTab.url = target;

    activeTab.view.webContents.loadURL(target).catch(console.error);

    resizeActiveTab();
    sendTabList();
}

function goHome() {
    if (!activeTab) return;

    activeTab.url = "about:blank";

    activeTab.view.webContents
        .loadURL("about:blank")
        .catch(console.error);

    resizeActiveTab();
    sendActiveTabInfo(activeTab);
    sendTabList();
}

/* WINDOW */

function createWindow() {
    win = new BrowserWindow({
        width: 1300,
        height: 850,
        minWidth: 800,
        minHeight: 600,
        backgroundColor: "#101116",
        autoHideMenuBar: true,

        webPreferences: {
            preload: path.join(__dirname, "preload.js"),
            contextIsolation: true,
            nodeIntegration: false,
            sandbox: false
        }
    });

    win.loadFile(path.join(__dirname, "index.html"));

    win.on("resize", resizeActiveTab);

    win.on("enter-full-screen", () => {
        sendToUI("fullscreen-changed", true);
    });

    win.on("leave-full-screen", () => {
        sendToUI("fullscreen-changed", false);
    });

    win.webContents.once("did-finish-load", () => {
        createTab();
    });

    win.on("closed", () => {
        win = null;
        tabs = [];
        activeTab = null;
    });
}

/* TAB IPC */

ipcMain.handle("new-tab", () => createTab());
ipcMain.handle("switch-tab", (_, id) => switchTab(id));
ipcMain.handle("close-tab", (_, id) => closeTab(id));
ipcMain.handle("navigate", (_, url) => navigate(url));
ipcMain.handle("go-home", () => goHome());

ipcMain.handle("back", () => {
    if (activeTab?.view.webContents.canGoBack()) {
        activeTab.view.webContents.goBack();
    }
});

ipcMain.handle("forward", () => {
    if (activeTab?.view.webContents.canGoForward()) {
        activeTab.view.webContents.goForward();
    }
});

ipcMain.handle("reload", () => {
    if (activeTab) {
        activeTab.view.webContents.reload();
    }
});

ipcMain.handle("toggle-fullscreen", () => {
    if (win) {
        win.setFullScreen(!win.isFullScreen());
    }
});

ipcMain.handle("hide-active-view", () => {
    activeViewHidden = true;
    resizeActiveTab();
});

ipcMain.handle("show-active-view", () => {
    activeViewHidden = false;
    resizeActiveTab();
});

/* SETTINGS IPC */

ipcMain.handle("get-settings", () => getSettings());
ipcMain.handle("save-settings", (_, data) => saveSettings(data));

ipcMain.handle("clear-browsing-data", async () => {
    await session.defaultSession.clearCache();
    await session.defaultSession.clearStorageData();

    writeData("history.json", []);

    return true;
});

/* BOOKMARK IPC */

ipcMain.handle("add-bookmark", () => {
    if (!activeTab) return getBookmarks();

    const url = activeTab.view.webContents.getURL();

    if (!url || !/^https?:\/\//i.test(url)) {
        return getBookmarks();
    }

    const bookmarks = getBookmarks();

    if (!bookmarks.some(item => item.url === url)) {
        bookmarks.push({
            title: activeTab.view.webContents.getTitle() || url,
            url
        });
    }

    return saveBookmarks(bookmarks);
});

ipcMain.handle("get-bookmarks", () => getBookmarks());
ipcMain.handle("open-bookmark", (_, url) => navigate(url));

ipcMain.handle("delete-bookmark", (_, url) => {
    return saveBookmarks(
        getBookmarks().filter(item => item.url !== url)
    );
});

/* HISTORY IPC */

ipcMain.handle("get-history", () => getHistory());
ipcMain.handle("open-history", (_, url) => navigate(url));

ipcMain.handle("delete-history", (_, id) => {
    const history = getHistory().filter(item => item.id !== id);

    writeData("history.json", history);

    return history;
});

ipcMain.handle("clear-history", () => {
    writeData("history.json", []);
    return [];
});

/* DOWNLOAD IPC */

ipcMain.handle("get-downloads", () => getDownloads());

ipcMain.handle("cancel-download", (_, id) => {
    activeDownloads.get(id)?.cancel();
});

ipcMain.handle("open-download", async (_, id) => {
    const item = downloads.find(download => download.id === id);

    if (
        item?.status === "Completed" &&
        item.savePath &&
        fs.existsSync(item.savePath)
    ) {
        await shell.openPath(item.savePath);
    }
});

ipcMain.handle("show-download", (_, id) => {
    const item = downloads.find(download => download.id === id);

    if (item?.savePath && fs.existsSync(item.savePath)) {
        shell.showItemInFolder(item.savePath);
    }
});

ipcMain.handle("clear-downloads", () => {
    downloads = downloads.filter(item => activeDownloads.has(item.id));

    writeData("downloads.json", downloads);
    sendDownloads();

    return downloads;
});

/* START */

app.whenReady().then(() => {
    loadSettings();

    downloads = readData("downloads.json", []);

    nextDownloadId = downloads.reduce(
        (max, item) => Math.max(max, item.id || 0),
        0
    ) + 1;

    setupPrivacy();
    setupDownloads();
    createWindow();
});

app.on("window-all-closed", () => {
    if (process.platform !== "darwin") {
        app.quit();
    }
});

app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) {
        createWindow();
    }
});
