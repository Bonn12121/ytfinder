# YT Dub Finder

A premium, glassmorphic web tool to scan YouTube channels and detect multi-language dubbed audio tracks instantly without manual catalog searching.

---

## ⚡ Features & Benefits

- **Fast**: Runs a concurrent scanning queue (4 parallel workers) to check audio tracks and caption metadata in seconds.
- **Free**: Utilizes local page scraping and automatic InnerTube API key extraction. Zero paid API keys or subscriptions required.
- **Optimized**: Employs backend-side caching to prevent duplicate fetch calls, and supports advanced InnerTube pagination for large-scale queries.

---

## 📖 User Guide

### 1. Installation
Clone the repository and install dependencies:
```bash
npm install
```

### 2. Running Locally
Start the local server:
```bash
npm start
```
The application will launch and be available at: **`http://localhost:3000`**

### 3. Usage Steps
1. Open the tool in your web browser.
2. Enter a YouTube channel URL, custom handle (e.g., `@MrBeast`), or simple username.
3. Select your **Target Dub Language** (or choose "Show All Available Dubs").
4. Configure the **Scan Limit** (e.g., 30, 50, 100, 200, 500, or All Videos).
5. Choose your preferred **Sort Order** (Newest to Oldest or Oldest to Newest).
6. Click **Scan Channel**.
7. The scanner will run concurrently. Results matching the target language will dynamically appear in green, while others are hidden by default. Use the **All Scanned** and **Matches Only** toggles to switch views.

---

## ⚖️ Terms of Service (TOS)

- **Strict Localhost Only**: This application is designed, optimized, and licensed to run **strictly on localhost**. You are **not** permitted to deploy, host, or distribute this application on public hosting services, cloud servers, or CDNs (such as Vercel, GitHub Pages, Heroku, etc.).
- **Personal & Educational Use Only**: This tool is provided solely for personal research, educational analysis, and local testing.
- **No Malicious Use**: You are strictly prohibited from using this tool for scraping/crawling campaigns, denial-of-service attempts, spamming, or any malicious purposes that violate YouTube's Terms of Service. The developers are not liable for any account actions or IP blocks resulting from abusive request rates.
