// Page tours. Each step: { target?, title, body, tip? }.
// Without a target the step is a centred introduction. Steps whose element
// isn't on screen (for example a button your role doesn't have) are skipped.

const el = (testid) => `[data-testid="${testid}"]`;
const first = (prefix) => `[data-testid^="${prefix}"]`;

export const TOURS = {
  "/dashboard": [
    { title: "Welcome to Clara Campaigns", body: "Write newsletters, send them to your contacts and see who reads them. This short tour shows where everything is. You can replay it on any page from Help." },
    { target: el("floating-rail"), title: "Everything starts here", body: "This bar takes you to every part of Clara Campaigns. Hover an icon to see its name." },
    { target: el("nav-campaigns"), title: "Newsletters", body: "Write, schedule and send your newsletters. Drafts save themselves." },
    { target: el("nav-analytics"), title: "Analytics", body: "Opens, clicks and the best time to send, across all your newsletters." },
    { target: el("nav-contacts"), title: "Contacts", body: "The people who get your newsletters. Import a list or add people one by one." },
    { target: el("nav-qr"), title: "QR codes", body: "Follow the scans of QR codes you made in Clara's content library." },
    { target: el("nav-branding"), title: "Branding", body: "Your logo, colours and website. New newsletters use them automatically." },
    { target: el("nav-integrations"), title: "Email sending", body: "Connect your own mail server so newsletters leave from your own address.", tip: "Until then, sending runs in simulation mode: nothing is delivered, but you can test everything." },
    { target: el("workspace-switcher"), title: "Workspaces", body: "Each company or brand gets its own workspace, with its own newsletters, contacts and settings. Switch or add one here." },
    { target: el("dashboard-attention"), title: "What needs you", body: "Drafts to finish, newsletters about to go out and other things worth a look." },
    { target: el("new-campaign-btn"), title: "Start a newsletter", body: "Opens the editor with ready-made layouts, or an empty email you fill yourself." },
    { target: el("global-search-btn"), title: "Search", body: "Find any newsletter or contact.", tip: "Shortcut: Ctrl K (⌘ K on a Mac), from anywhere." },
    { target: el("help-tour-btn"), title: "Help", body: "Ask Koodh Support a question, send a screen recording of a problem, or replay this tour." },
    { target: el("profile-dock"), title: "Your account", body: "Profile, password and two-factor login, light or dark mode, and signing out." },
  ],

  "/campaigns": [
    { title: "Your newsletters", body: "Drafts, scheduled and sent newsletters, newest first." },
    { target: el("new-campaign-btn"), title: "New newsletter", body: "Opens the editor to make a new one." },
    { target: first("campaign-card-"), title: "One newsletter", body: "Its status, subject and, once sent, how many people opened and clicked it." },
    { target: el("schedule-countdown"), title: "Scheduled", body: "Shows when this newsletter goes out. Cancel the schedule with the button next to it." },
    { target: first("edit-"), title: "Edit or view", body: "Opens the newsletter in the editor." },
    { target: first("analytics-"), title: "Results", body: "Opens, clicks and who received it, for this newsletter." },
    { target: first("delete-"), title: "Delete", body: "Removes the newsletter and its results. You're asked to confirm first." },
  ],

  "/campaigns/builder": [
    { title: "The newsletter editor", body: "You build the email from blocks: headings, text, images, buttons and more. Everything saves automatically." },
    { target: el("campaign-subject-input"), title: "Subject", body: "What people see first in their inbox. Required — and your newsletter is named after it." },
    { target: el("campaign-preheader-input"), title: "Preview text", body: "The grey line after the subject in most inboxes. The card next to it shows how it will look." },
    { target: el("empty-canvas"), title: "Pick a layout", body: "Start from a ready-made layout, or start empty and add blocks yourself." },
    { target: first("add-block-"), title: "Blocks", body: "Drag a block into the email, or click it to add it below the selected block.", tip: "Hover a block to see a short animation of what it does." },
    { target: el("add-block-columns"), title: "Columns", body: "Build your own grid of 1 to 6 columns and drag blocks into them. On phones the columns stack." },
    { target: el("builder-canvas"), title: "Your email", body: "Click a block to edit it on the right. Drag blocks to move them, or use + between blocks to add one." },
    { target: el("block-settings"), title: "Settings", body: "Text, colours, links and spacing of the selected block." },
    { target: el("left-tab-layers"), title: "Layers", body: "All blocks in order, also the ones inside columns. Drag to reorder." },
    { target: el("left-tab-style"), title: "Style", body: "Background colours, font and rounded corners for the whole email." },
    { target: el("undo-btn"), title: "Undo and redo", body: "Made a mistake? Undo it.", tip: "Ctrl Z / ⌘ Z to undo, Delete removes the selected block, Ctrl D duplicates it." },
    { target: el("device-mobile"), title: "Phone view", body: "See how the email looks on a phone." },
    { target: el("preview-btn"), title: "Preview", body: "The email exactly as it will arrive, including the footer, on desktop and phone." },
    { target: el("send-btn"), title: "Send", body: "Choose who gets it, send a test to yourself, send now or schedule it." },
  ],

  "/analytics": [
    { title: "Analytics", body: "How your newsletters perform, across this whole workspace." },
    { target: el("analytics-campaign-filter"), title: "Filter", body: "Look at one newsletter, or narrow it down to a contact category." },
    { target: el("kpi-open-rate"), title: "Open and click rates", body: "Of everyone who received a newsletter, how many opened it and how many clicked a link." },
    { target: el("chart-timeseries"), title: "Over time", body: "Sent, opened and clicked per day." },
    { target: el("chart-besttime"), title: "Best time to send", body: "When your readers open most. Darker means more opens." },
    { target: el("analytics-calendar"), title: "Calendar", body: "Click a day to see what was sent and how it did." },
  ],

  "/campaigns/analytics": [
    { title: "Results of this newsletter", body: "How many people received, opened and clicked it — updated live while people read." },
    { target: el("campaign-funnel"), title: "From sent to clicked", body: "Each step shows how many people made it that far." },
    { target: first("recipient-row-"), title: "Per person", body: "Who opened and clicked, and how often." },
  ],

  "/contacts": [
    { title: "Contacts", body: "Everyone who can get your newsletters. People who unsubscribe are never emailed again." },
    { target: el("contact-search"), title: "Search", body: "Find someone by email, name or company." },
    { target: el("import-csv-btn"), title: "Import", body: "Add many people at once from a CSV file, for example an export from Excel. You can put them straight into a category." },
    { target: el("add-contact-btn"), title: "Add one", body: "Add a single person by hand." },
    { target: el("export-csv-btn"), title: "Export", body: "Download the whole list as a CSV file." },
    { target: first("history-contact-"), title: "History", body: "Which newsletters this person got, opened and clicked." },
    { target: first("edit-contact-"), title: "Edit", body: "Change the details or categories of this person." },
  ],

  "/qr": [
    { title: "QR codes", body: "Follow the scans of QR codes from Clara's content library: how often, from which devices and where." },
    { target: el("qr-add-btn"), title: "Follow a QR code", body: "Paste the tracking API link of a QR code from Clara.", tip: "In Clara, the QR panel has a “Follow in Clara Campaigns” button that fills this in for you." },
    { target: el("qr-kpi-scans"), title: "Scans", body: "All scans of your QR codes in the chosen period." },
    { target: el("qr-list"), title: "Your QR codes", body: "Click one for its own charts: scans per day, devices, countries and the latest scans." },
  ],

  "/qr/detail": [
    { title: "One QR code", body: "Everything about the scans of this code. It refreshes every minute." },
    { target: el("qr-chart-days"), title: "Period", body: "Choose how far back to look." },
    { target: el("qr-detail-scans"), title: "Latest scans", body: "When, on what device and from where." },
    { target: el("qr-remove"), title: "Stop following", body: "Removes the code here. Nothing changes in Clara." },
  ],

  "/branding": [
    { title: "Branding", body: "How your newsletters look. The preview shows changes straight away." },
    { target: el("upload-logo-btn"), title: "Logo", body: "Shown at the top of new newsletters and in the footer of every email." },
    { target: el("brand-primary-picker"), title: "Main colour", body: "Used for buttons and accents." },
    { target: el("brand-accent-picker"), title: "Accent colour", body: "Used for headings and details." },
    { target: el("branding-website"), title: "Website", body: "Linked from your logo and the email footer." },
    { target: el("branding-preview"), title: "Preview", body: "A sample newsletter in your style." },
    { target: el("save-branding-btn"), title: "Save", body: "New newsletters use your branding from now on." },
  ],

  "/developers": [
    { title: "Sign-up form and API", body: "Let people subscribe from your website, with a ready-made form or through the API." },
    { target: el("website-input"), title: "Your website", body: "Where your sign-up form lives. Needed before the form can be used." },
    { target: el("form-url-card"), title: "Ready-made form", body: "A sign-up page you can link to or embed. Share the link anywhere." },
    { target: el("edit-form-card"), title: "Customise the form", body: "Title, text, which fields to ask for and the thank-you message." },
    { target: el("categories-card"), title: "Categories", body: "Let people pick what they want to receive, so you can send to one category later." },
    { target: el("api-key-card"), title: "API key", body: "For your developer, to add subscribers from your own website or app. Keep it secret." },
  ],

  "/integrations": [
    { title: "Email sending", body: "Connect your own mail server, so newsletters come from your own address and land well in inboxes." },
    { target: first("smtp-preset-"), title: "Your provider", body: "Pick your provider, like Microsoft 365 or Gmail, and we fill in the technical settings." },
    { target: el("smtp-config-card"), title: "Server details", body: "Your login and the sender name and address people see." },
    { target: el("test-smtp-config"), title: "Test it", body: "Sends a test email to you, so you know it works before a real newsletter goes out." },
    { target: el("timezone-card"), title: "Time zone", body: "Scheduled newsletters go out at this local time." },
  ],

  "/settings": [
    { title: "Account and security", body: "Your own account: photo, password, two-factor login and AI connections." },
    { target: el("upload-avatar-btn"), title: "Profile photo", body: "Without a photo, your initials are shown." },
    { target: el("current-password"), title: "Password", body: "Enter your current password, then the new one twice." },
    { target: el("regen-backup-codes-btn"), title: "Backup codes", body: "One-time codes to log in if you lose your authenticator app. Keep them somewhere safe." },
    { target: el("mcp-connect-btn"), title: "Connect an AI app", body: "Let Claude or ChatGPT read your results or write drafts for you. You choose exactly what it may do." },
  ],

  "/plans": [
    { title: "Plans", body: "What your plan includes and how much you can send." },
    { target: first("plan-card-"), title: "Plans", body: "Compare plans and ask for a change. Koodh gets back to you about paid plans." },
  ],

  "/admin": [
    { title: "Administration", body: "Users, licences and workspaces of the whole platform." },
    { target: el("admin-tab-users"), title: "Users", body: "Everyone with an account. Give licences and link people to workspaces." },
    { target: first("assign-companies-"), title: "Workspaces and roles", body: "Choose which workspaces someone can use, and their role there: Manager, Editor or Viewer." },
    { target: el("admin-tab-companies"), title: "Workspaces", body: "All workspaces on the platform." },
  ],
};

export function getTourSteps(pathname) {
  if (/^\/campaigns\/[^/]+\/analytics$/.test(pathname)) return TOURS["/campaigns/analytics"];
  if (pathname === "/campaigns/new" || /^\/campaigns\/[^/]+$/.test(pathname)) return TOURS["/campaigns/builder"];
  if (/^\/qr\/[^/]+$/.test(pathname)) return TOURS["/qr/detail"];
  return TOURS[pathname] || null;
}
