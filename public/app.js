document.addEventListener('DOMContentLoaded', () => {
  // Elements
  const searchForm = document.getElementById('search-form');
  const channelInput = document.getElementById('channel-input');
  const languageSelect = document.getElementById('language-select');
  const limitSelect = document.getElementById('limit-select');
  const sortSelect = document.getElementById('sort-select');
  const searchBtn = document.getElementById('search-btn');
  const btnSpinner = searchBtn.querySelector('.btn-spinner');
  const btnText = searchBtn.querySelector('span');

  const channelProfile = document.getElementById('channel-profile');
  const channelBanner = document.getElementById('channel-banner');
  const channelAvatar = document.getElementById('channel-avatar');
  const channelTitle = document.getElementById('channel-title');
  const channelHandle = document.getElementById('channel-handle');
  const channelSubs = document.getElementById('channel-subs');
  const channelVidsCount = document.getElementById('channel-vids-count');

  const scannerControls = document.getElementById('scanner-controls');
  const scanStatusText = document.getElementById('scan-status-text');
  const progressBar = document.getElementById('progress-bar');
  const filterInput = document.getElementById('filter-input');
  const showAllBtn = document.getElementById('show-all-btn');
  const showMatchesBtn = document.getElementById('show-matches-btn');

  const statTotal = document.getElementById('stat-total');
  const statScanned = document.getElementById('stat-scanned');
  const statMatched = document.getElementById('stat-matched');

  const videoGrid = document.getElementById('video-grid');
  const emptyStateView = document.getElementById('empty-state-view');

  // Application State
  let activeVideos = []; // List of loaded videos
  let scanStats = {
    total: 0,
    scanned: 0,
    matched: 0
  };
  let activeScanController = null; // To cancel active scan if user starts a new one
  let activeFilterMode = 'all'; // 'all' or 'matches'

  // Submit Handler
  searchForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const channelVal = channelInput.value.trim();
    if (!channelVal) return;

    // Reset interface and abort any running scan
    if (activeScanController) {
      activeScanController.abort();
    }
    activeScanController = new AbortController();

    resetUI();
    setLoadingState(true);

    try {
      const limitVal = limitSelect.value;
      const sortVal = sortSelect.value;
      const response = await fetch(`/api/channel-videos?url=${encodeURIComponent(channelVal)}&limit=${limitVal}&sort=${sortVal}`, {
        signal: activeScanController.signal
      });

      if (!response.ok) {
        const errorData = await response.json();
        throw new Error(errorData.error || 'Failed to load channel videos');
      }

      const data = await response.json();
      
      if (!data.videos || data.videos.length === 0) {
        throw new Error('No videos found on this channel. Make sure it is not empty.');
      }

      // 1. Render Channel Header Profile
      displayChannelHeader(data.channel);

      // 2. Initialize Videos State
      activeVideos = data.videos.map(v => ({
        ...v,
        status: 'pending', // 'pending', 'scanning', 'matched', 'no-match'
        languages: [],
        originalLanguage: 'Unknown',
        isMatched: false
      }));

      // Initialize filter mode based on language selection
      activeFilterMode = languageSelect.value === 'all' ? 'all' : 'matches';
      if (languageSelect.value === 'all') {
        showAllBtn.classList.add('active');
        showMatchesBtn.classList.remove('active');
      } else {
        showMatchesBtn.classList.add('active');
        showAllBtn.classList.remove('active');
      }

      scanStats.total = activeVideos.length;
      scanStats.scanned = 0;
      scanStats.matched = 0;

      updateStatsUI();

      // 3. Render Cards in Pending State
      renderVideoCards(activeVideos);
      applyFilters(); // Hide non-matching/pending cards initially if in matches mode
      emptyStateView.classList.add('hidden');
      scannerControls.classList.remove('hidden');

      // 4. Start concurrent scanning
      setLoadingState(false); // Enable search form again
      startScanning(activeVideos, languageSelect.value, activeScanController.signal);

    } catch (err) {
      if (err.name === 'AbortError') return;
      console.error(err);
      showErrorState(err.message || 'An error occurred while scanning.');
      setLoadingState(false);
    }
  });

  // Toggle Filters
  showAllBtn.addEventListener('click', () => {
    showAllBtn.classList.add('active');
    showMatchesBtn.classList.remove('active');
    activeFilterMode = 'all';
    applyFilters();
  });

  showMatchesBtn.addEventListener('click', () => {
    showMatchesBtn.classList.add('active');
    showAllBtn.classList.remove('active');
    activeFilterMode = 'matches';
    applyFilters();
  });

  // Filter input typing
  filterInput.addEventListener('input', () => {
    applyFilters();
  });

  // UI helpers
  function resetUI() {
    videoGrid.innerHTML = '';
    videoGrid.appendChild(emptyStateView);
    emptyStateView.classList.remove('hidden');
    channelProfile.classList.add('hidden');
    scannerControls.classList.add('hidden');
    filterInput.value = '';
    filterInput.disabled = true;
    showAllBtn.classList.add('active');
    showMatchesBtn.classList.remove('active');
    activeFilterMode = 'all';
    progressBar.style.width = '0%';
  }

  function setLoadingState(isLoading) {
    if (isLoading) {
      searchBtn.disabled = true;
      channelInput.disabled = true;
      languageSelect.disabled = true;
      limitSelect.disabled = true;
      sortSelect.disabled = true;
      btnSpinner.classList.remove('hidden');
      btnText.textContent = 'Loading Channel...';
    } else {
      searchBtn.disabled = false;
      channelInput.disabled = false;
      languageSelect.disabled = false;
      limitSelect.disabled = false;
      sortSelect.disabled = false;
      btnSpinner.classList.add('hidden');
      btnText.textContent = 'Scan Channel';
    }
  }

  function showErrorState(msg) {
    videoGrid.innerHTML = `
      <div class="error-card">
        <h4>⚠️ Scanning Error</h4>
        <p>${msg}</p>
      </div>
    `;
  }

  function displayChannelHeader(channel) {
    if (channel.banner) {
      channelBanner.style.backgroundImage = `url(${channel.banner})`;
      channelBanner.classList.remove('hidden');
    } else {
      channelBanner.style.backgroundImage = 'none';
      channelBanner.classList.add('hidden');
    }
    
    channelAvatar.src = channel.avatar || 'https://www.gstatic.com/youtube/img/channels/shop_default_profile.png';
    channelTitle.textContent = channel.title;
    channelHandle.textContent = channel.handle || '';
    channelSubs.textContent = channel.subscribers || '';
    channelVidsCount.textContent = channel.videosCount || '';
    
    channelProfile.classList.remove('hidden');
  }

  function updateStatsUI() {
    statTotal.textContent = scanStats.total;
    statScanned.textContent = scanStats.scanned;
    statMatched.textContent = scanStats.matched;
    
    const pct = scanStats.total > 0 ? (scanStats.scanned / scanStats.total) * 100 : 0;
    progressBar.style.width = `${pct}%`;
  }

  function renderVideoCards(videosList) {
    // Keep empty state in DOM but hidden
    videoGrid.innerHTML = '';
    videoGrid.appendChild(emptyStateView);
    emptyStateView.classList.add('hidden');

    videosList.forEach(video => {
      const card = createVideoCardElement(video);
      videoGrid.appendChild(card);
    });
  }

  function createVideoCardElement(video) {
    const card = document.createElement('article');
    card.className = `video-card video-item`;
    card.id = `card-${video.videoId}`;
    card.setAttribute('data-title', video.title.toLowerCase());
    
    card.innerHTML = `
      <div class="thumbnail-container">
        <img src="${video.thumbnail}" alt="${video.title}" class="video-thumbnail" loading="lazy">
        <span class="duration-badge">${video.duration}</span>
      </div>
      <div class="video-body">
        <span class="scan-status-badge pending" id="badge-${video.videoId}">Pending</span>
        <h4 class="video-title" title="${video.title}">${video.title}</h4>
        <div class="video-meta">
          <span>${video.views}</span>
          <span>${video.publishedTime}</span>
        </div>
        <div class="languages-detail hidden" id="langs-${video.videoId}">
          <p><strong>Audio Tracks:</strong></p>
          <div class="lang-list" id="lang-list-${video.videoId}"></div>
        </div>
        <div class="card-action">
          <a href="https://www.youtube.com/watch?v=${video.videoId}" target="_blank" class="watch-btn">
            <svg viewBox="0 0 24 24" fill="currentColor">
              <path d="M8 5v14l11-7z"/>
            </svg>
            Watch Video
          </a>
        </div>
      </div>
    `;
    return card;
  }

  // Scanning engine (concurrent queue)
  async function startScanning(videosList, targetLanguage, abortSignal) {
    filterInput.disabled = false;
    scanStatusText.textContent = `Scanning videos for dubbed audio...`;

    let currentIndex = 0;
    const concurrency = 4; // Check 4 videos in parallel
    const workers = [];

    const worker = async () => {
      while (currentIndex < videosList.length && !abortSignal.aborted) {
        const videoIdx = currentIndex++;
        const video = videosList[videoIdx];
        
        try {
          await checkSingleVideo(video, targetLanguage, abortSignal);
        } catch (e) {
          console.error(`Worker error checking video ${video.videoId}:`, e);
        }
      }
    };

    for (let i = 0; i < Math.min(concurrency, videosList.length); i++) {
      workers.push(worker());
    }

    await Promise.all(workers);

    if (!abortSignal.aborted) {
      scanStatusText.textContent = `Scan complete! Found ${scanStats.matched} matching videos.`;
      // Apply filters one last time in case they set "Matches Only" during the scan
      applyFilters();
    }
  }

  async function checkSingleVideo(video, targetLanguage, abortSignal) {
    // 1. Update UI to "Scanning"
    updateCardStatus(video.videoId, 'scanning');
    
    try {
      const response = await fetch(`/api/check-video?videoId=${video.videoId}`, {
        signal: abortSignal
      });

      if (!response.ok) {
        throw new Error('Network response not ok');
      }

      const result = await response.json();
      
      // Update local state
      video.languages = result.languages || [];
      video.originalLanguage = result.originalLanguage || 'Unknown';
      
      // Determine match
      if (targetLanguage === 'all') {
        // If "all" language is selected, a "match" is any video with more than 1 audio track
        // or any video with languages detected
        video.isMatched = video.languages.length > 0;
      } else {
        // Match specific language name (e.g. "Vietnamese")
        video.isMatched = video.languages.some(lang => 
          lang.toLowerCase() === targetLanguage.toLowerCase()
        );
      }

      video.status = video.isMatched ? 'matched' : 'no-match';
      
      // Update counts
      scanStats.scanned++;
      if (video.isMatched) {
        scanStats.matched++;
      }
      
      // 2. Update UI Card details
      updateCardResult(video, targetLanguage);
      updateStatsUI();
      applyFilters();

    } catch (e) {
      if (e.name === 'AbortError') return;
      console.error(`Error scanning video: ${video.videoId}`, e);
      video.status = 'no-match';
      scanStats.scanned++;
      updateCardStatus(video.videoId, 'no-match');
      updateStatsUI();
      applyFilters();
    }
  }

  function updateCardStatus(videoId, status) {
    const badge = document.getElementById(`badge-${videoId}`);
    if (!badge) return;

    badge.className = `scan-status-badge ${status}`;
    
    if (status === 'scanning') {
      badge.innerHTML = `<span class="scanning-dot"></span>Scanning...`;
    } else if (status === 'no-match') {
      badge.textContent = 'Original Only';
    }
  }

  function updateCardResult(video, targetLanguage) {
    const card = document.getElementById(`card-${video.videoId}`);
    const badge = document.getElementById(`badge-${video.videoId}`);
    const langsDetail = document.getElementById(`langs-${video.videoId}`);
    const langList = document.getElementById(`lang-list-${video.videoId}`);

    if (!card || !badge || !langsDetail || !langList) return;

    // Apply matched style or original only style
    if (video.isMatched) {
      card.classList.add('matched-card');
      badge.className = 'scan-status-badge matched';
      
      if (targetLanguage === 'all') {
        badge.textContent = video.languages.length > 1 ? 'Multi-Dubbed' : 'Original Audio';
      } else {
        badge.textContent = `Dubbed: ${targetLanguage}`;
      }
    } else {
      card.classList.remove('matched-card');
      badge.className = 'scan-status-badge no-match';
      badge.textContent = 'Original Only';
    }

    // Populate languages list
    langList.innerHTML = '';
    if (video.languages.length > 0) {
      video.languages.forEach(lang => {
        const tag = document.createElement('span');
        tag.className = 'lang-tag';
        
        // Highlight the matched language
        const isTargetMatch = targetLanguage !== 'all' && lang.toLowerCase() === targetLanguage.toLowerCase();
        if (isTargetMatch) {
          tag.classList.add('highlight');
        }
        
        // Mark if it's the original track
        const isOriginal = lang.toLowerCase() === video.originalLanguage.toLowerCase();
        tag.textContent = lang + (isOriginal ? ' (Original)' : '');
        langList.appendChild(tag);
      });
      langsDetail.classList.remove('hidden');
    } else {
      langsDetail.classList.add('hidden');
    }
  }

  function applyFilters() {
    const filterText = filterInput.value.toLowerCase().trim();
    const cards = videoGrid.querySelectorAll('.video-item');

    let visibleCount = 0;

    activeVideos.forEach(video => {
      const card = document.getElementById(`card-${video.videoId}`);
      if (!card) return;

      const titleMatches = video.title.toLowerCase().includes(filterText);
      
      let filterModeMatches = true;
      if (activeFilterMode === 'matches') {
        filterModeMatches = video.isMatched;
      }

      if (titleMatches && filterModeMatches) {
        card.classList.remove('hidden');
        visibleCount++;
      } else {
        card.classList.add('hidden');
      }
    });

    // Handle empty search results state
    const existingNoResults = document.getElementById('no-results-view');
    if (existingNoResults) {
      existingNoResults.remove();
    }

    if (visibleCount === 0 && activeVideos.length > 0) {
      const noResults = document.createElement('div');
      noResults.id = 'no-results-view';
      noResults.className = 'empty-state';
      noResults.innerHTML = `
        <div class="empty-icon">🔍</div>
        <h3>No matching videos found</h3>
        <p>Try adjusting your search query or filter settings.</p>
      `;
      videoGrid.appendChild(noResults);
    }
  }
});
