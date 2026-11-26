
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("browser", {
    // Tabs
    newTab: () => ipcRenderer.invoke("new-tab"),
    switchTab: id => ipcRenderer.invoke("switch-tab", id),
    closeTab: id => ipcRenderer.invoke("close-tab", id),

    // Navigation
    navigate: url => ipcRenderer.invoke("navigate", url),
    goHome: () => ipcRenderer.invoke("go-home"),
    back: () => ipcRenderer.invoke("back"),
    forward: () => ipcRenderer.invoke("forward"),
    reload: () => ipcRenderer.invoke("reload"),
    toggleFullscreen: () => ipcRenderer.invoke("toggle-fullscreen"),

    // Navigation
navigate: url => ipcRenderer.invoke("navigate", url),
goHome: () => ipcRenderer.invoke("go-home"),
back: () => ipcRenderer.invoke("back"),
forward: () => ipcRenderer.invoke("forward"),
reload: () => ipcRenderer.invoke("reload"),
toggleFullscreen: () => ipcRenderer.invoke("toggle-fullscreen"),

hideActiveView: () => ipcRenderer.invoke("hide-active-view"),
showActiveView: () => ipcRenderer.invoke("show-active-view"),

    // Settings
    getSettings: () => ipcRenderer.invoke("get-settings"),
    saveSettings: settings => ipcRenderer.invoke("save-settings", settings),
    clearBrowsingData: () => ipcRenderer.invoke("clear-browsing-data"),

    // Bookmarks
    addBookmark: () => ipcRenderer.invoke("add-bookmark"),
    getBookmarks: () => ipcRenderer.invoke("get-bookmarks"),
    openBookmark: url => ipcRenderer.invoke("open-bookmark", url),
    deleteBookmark: url => ipcRenderer.invoke("delete-bookmark", url),

    // Sidebar shortcuts
    getSidebarShortcuts: () =>
        ipcRenderer.invoke("get-sidebar-shortcuts"),

    addSidebarShortcut: shortcut =>
        ipcRenderer.invoke("add-sidebar-shortcut", shortcut),

    deleteSidebarShortcut: id =>
        ipcRenderer.invoke("delete-sidebar-shortcut", id),

    // History
    getHistory: () => ipcRenderer.invoke("get-history"),
    openHistory: url => ipcRenderer.invoke("open-history", url),
    deleteHistory: id => ipcRenderer.invoke("delete-history", id),
    clearHistory: () => ipcRenderer.invoke("clear-history"),

    // Downloads
    getDownloads: () => ipcRenderer.invoke("get-downloads"),
    cancelDownload: id => ipcRenderer.invoke("cancel-download", id),
    openDownload: id => ipcRenderer.invoke("open-download", id),
    showDownload: id => ipcRenderer.invoke("show-download", id),
    clearDownloads: () => ipcRenderer.invoke("clear-downloads"),

    // Events
    onTabsUpdated: callback => {
        ipcRenderer.on("tabs-updated", (_, data) => callback(data));
    },

    onTabTitle: callback => {
        ipcRenderer.on("tab-title", (_, data) => callback(data));
    },

    onUrlChanged: callback => {
        ipcRenderer.on("url-changed", (_, data) => callback(data));
    },

    onActiveTab: callback => {
        ipcRenderer.on("active-tab", (_, id) => callback(id));
    },

    onActiveTabInfo: callback => {
        ipcRenderer.on("active-tab-info", (_, data) => callback(data));
    },

    onDownloadsUpdated: callback => {
        ipcRenderer.on("downloads-updated", (_, data) => callback(data));
    },

    onFullscreenChanged: callback => {
        ipcRenderer.on("fullscreen-changed", (_, value) => callback(value));
    }
});
