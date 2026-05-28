import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = process.env.PORT || 3000;

// Simple in-memory cache to store video languages to speed up scanning
// Key: videoId, Value: { languages: string[], originalLanguage: string }
const videoCache = new Map();
const MAX_CACHE_SIZE = 1000;

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// Helper to normalize input to a valid YouTube channel videos URL with sorting
function resolveChannelInput(input, sort) {
  let url = input.trim();
  if (url.startsWith('@')) {
    url = `https://www.youtube.com/${url}`;
  } else if (!url.startsWith('http')) {
    if (url.includes('youtube.com') || url.includes('youtu.be')) {
      url = 'https://' + url;
    } else {
      url = `https://www.youtube.com/@${url}`; // Assume it's a handle
    }
  }
  
  try {
    const parsed = new URL(url);
    let path = parsed.pathname;
    if (path.endsWith('/')) path = path.slice(0, -1);
    
    // Check if it's already /videos
    if (!path.endsWith('/videos') && !path.endsWith('/shorts') && !path.endsWith('/streams')) {
      path = path + '/videos';
    }
    parsed.pathname = path;
    
    // Set sort parameter: da = oldest first, dd = newest first
    if (sort === 'oldest') {
      parsed.searchParams.set('sort', 'da');
    } else {
      parsed.searchParams.set('sort', 'dd');
    }
    return parsed.toString();
  } catch (e) {
    return url;
  }
}

// Route to fetch channel videos list
app.get('/api/channel-videos', async (req, res) => {
  const channelUrlInput = req.query.url;
  if (!channelUrlInput) {
    return res.status(400).json({ error: 'Channel URL is required' });
  }

  const sort = req.query.sort || 'latest';
  const limitInput = req.query.limit || '100';
  let maxVideos = 100;
  if (limitInput === 'all') {
    maxVideos = 5000;
  } else {
    maxVideos = parseInt(limitInput, 10) || 100;
  }

  const channelUrl = resolveChannelInput(channelUrlInput, sort);
  console.log(`Fetching videos (limit: ${limitInput}, sort: ${sort}) for normalized URL: ${channelUrl}`);

  try {
    const response = await fetch(channelUrl, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        'Accept-Language': 'en-US,en;q=0.9'
      }
    });

    if (!response.ok) {
      throw new Error(`Failed to fetch channel page. Status: ${response.status}`);
    }

    const html = await response.text();
    const regex = /var ytInitialData\s*=\s*({.+?});/;
    const match = html.match(regex);
    if (!match) {
      return res.status(404).json({ error: 'Could not find YouTube initial data. Make sure it is a valid channel URL.' });
    }

    const data = JSON.parse(match[1]);
    
    // 1. Extract Channel Metadata
    const header = data.header?.pageHeaderRenderer?.content?.pageHeaderViewModel;
    const channelMeta = data.metadata?.channelMetadataRenderer;

    const title = header?.title?.dynamicTextViewModel?.text?.content || channelMeta?.title || 'Unknown Channel';

    const avatarSources = header?.image?.decoratedAvatarViewModel?.avatar?.avatarViewModel?.image?.sources || channelMeta?.avatar?.thumbnails || [];
    const avatar = avatarSources.length > 0 ? avatarSources[avatarSources.length - 1].url : '';

    const bannerSources = header?.banner?.imageBannerViewModel?.image?.sources || [];
    const banner = bannerSources.length > 0 ? bannerSources[bannerSources.length - 1].url : '';

    let handle = '';
    let subscriberCount = '';
    let videoCount = '';

    const rows = header?.metadata?.contentMetadataViewModel?.metadataRows || [];
    if (rows.length > 0) {
      handle = rows[0]?.metadataParts?.[0]?.text?.content || '';
    }
    if (rows.length > 1) {
      subscriberCount = rows[1]?.metadataParts?.[0]?.text?.content || '';
      videoCount = rows[1]?.metadataParts?.[1]?.text?.content || '';
    }

    // 2. Extract Videos
    const videos = [];
    function findVideos(obj) {
      if (!obj || typeof obj !== 'object') return;
      
      // Modern YouTube layout (lockupViewModel)
      if (obj.lockupViewModel && obj.lockupViewModel.contentType === 'LOCKUP_CONTENT_TYPE_VIDEO') {
        const vm = obj.lockupViewModel;
        const videoId = vm.contentId;
        const videoTitle = vm.metadata?.lockupMetadataViewModel?.title?.content;
        
        const sources = vm.contentImage?.thumbnailViewModel?.image?.sources || [];
        const thumbnail = sources.length > 0 ? sources[sources.length - 1].url : `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
        
        let duration = '';
        const overlays = vm.contentImage?.thumbnailViewModel?.overlays || [];
        for (const overlay of overlays) {
          const badge = overlay.thumbnailBottomOverlayViewModel?.badges?.[0]?.thumbnailBadgeViewModel;
          if (badge && badge.text) {
            duration = badge.text;
            break;
          }
        }
        
        let views = '';
        let publishedTime = '';
        const metaRows = vm.metadata?.lockupMetadataViewModel?.metadata?.contentMetadataViewModel?.metadataRows || [];
        if (metaRows.length > 0 && metaRows[0].metadataParts) {
          const parts = metaRows[0].metadataParts;
          if (parts[0]?.text?.content) views = parts[0].text.content;
          if (parts[1]?.text?.content) publishedTime = parts[1].text.content;
        }
        
        videos.push({
          videoId,
          title: videoTitle,
          thumbnail,
          duration,
          views,
          publishedTime
        });
        return;
      }
      
      // Legacy layout (videoRenderer)
      if (obj.videoRenderer) {
        const vr = obj.videoRenderer;
        const videoId = vr.videoId;
        const videoTitle = vr.title?.runs?.[0]?.text || vr.title?.simpleText;
        const thumbnail = vr.thumbnail?.thumbnails?.[vr.thumbnail.thumbnails.length - 1]?.url || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
        const duration = vr.lengthText?.simpleText || '';
        const views = vr.viewCountText?.simpleText || '';
        const publishedTime = vr.publishedTimeText?.simpleText || '';
        
        videos.push({
          videoId,
          title: videoTitle,
          thumbnail,
          duration,
          views,
          publishedTime
        });
        return;
      }
      
      for (const key of Object.keys(obj)) {
        findVideos(obj[key]);
      }
    }
    
    findVideos(data);

    // 3. InnerTube Pagination to fetch up to 100 videos
    const apiKeyRegex = /"INNERTUBE_API_KEY"\s*:\s*"([^"]+)"/;
    const apiKeyMatch = html.match(apiKeyRegex);
    const apiKey = apiKeyMatch ? apiKeyMatch[1] : null;

    let continuationToken = '';
    function findContinuationToken(obj) {
      if (!obj || typeof obj !== 'object') return;
      if (obj.continuationItemRenderer) {
        const token = obj.continuationItemRenderer.continuationEndpoint?.continuationCommand?.token;
        if (token) {
          continuationToken = token;
        }
        return;
      }
      for (const key of Object.keys(obj)) {
        findContinuationToken(obj[key]);
        if (continuationToken) return;
      }
    }
    if (data.contents) {
      findContinuationToken(data.contents);
    }

    console.log(`Initial page got ${videos.length} videos. Continuation token found: ${continuationToken ? 'Yes' : 'No'}. API Key: ${apiKey ? 'Yes' : 'No'}`);

    let pageCount = 1;
    // We allow up to 170 pages (approx 5000 videos) for 'all' scans.
    const maxPages = limitInput === 'all' ? 170 : Math.ceil(maxVideos / 30) + 1;

    while (videos.length < maxVideos && continuationToken && apiKey && pageCount < maxPages) {
      pageCount++;
      try {
        const browseUrl = `https://www.youtube.com/youtubei/v1/browse?key=${apiKey}`;
        const browseResponse = await fetch(browseUrl, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
            'Origin': 'https://www.youtube.com',
            'Referer': channelUrl
          },
          body: JSON.stringify({
            continuation: continuationToken,
            context: {
              client: {
                clientName: 'WEB',
                clientVersion: '2.20240308.01.00',
                originalUrl: channelUrl,
                platform: 'DESKTOP',
                hl: 'en',
                gl: 'US'
              }
            }
          })
        });

        if (!browseResponse.ok) {
          console.error(`Browse API failed on page ${pageCount}: ${browseResponse.status}`);
          break;
        }

        const browseData = await browseResponse.json();
        const items = browseData.onResponseReceivedActions?.[0]?.appendContinuationItemsAction?.continuationItems || [];
        if (items.length === 0) {
          break;
        }

        let newContinuationToken = '';
        for (const item of items) {
          // Parse video items
          let vm = item.richItemRenderer?.content?.lockupViewModel;
          if (vm && vm.contentType === 'LOCKUP_CONTENT_TYPE_VIDEO') {
            const videoId = vm.contentId;
            const videoTitle = vm.metadata?.lockupMetadataViewModel?.title?.content;
            const sources = vm.contentImage?.thumbnailViewModel?.image?.sources || [];
            const thumbnail = sources.length > 0 ? sources[sources.length - 1].url : `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
            
            let duration = '';
            const overlays = vm.contentImage?.thumbnailViewModel?.overlays || [];
            for (const overlay of overlays) {
              const badge = overlay.thumbnailBottomOverlayViewModel?.badges?.[0]?.thumbnailBadgeViewModel;
              if (badge && badge.text) {
                duration = badge.text;
                break;
              }
            }
            
            let views = '';
            let publishedTime = '';
            const metaRows = vm.metadata?.lockupMetadataViewModel?.metadata?.contentMetadataViewModel?.metadataRows || [];
            if (metaRows.length > 0 && metaRows[0].metadataParts) {
              const parts = metaRows[0].metadataParts;
              if (parts[0]?.text?.content) views = parts[0].text.content;
              if (parts[1]?.text?.content) publishedTime = parts[1].text.content;
            }

            videos.push({
              videoId,
              title: videoTitle,
              thumbnail,
              duration,
              views,
              publishedTime
            });
          } else {
            const vr = item.richItemRenderer?.content?.videoRenderer || item.videoRenderer;
            if (vr) {
              const videoId = vr.videoId;
              const videoTitle = vr.title?.runs?.[0]?.text || vr.title?.simpleText;
              const thumbnail = vr.thumbnail?.thumbnails?.[vr.thumbnail.thumbnails.length - 1]?.url || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
              const duration = vr.lengthText?.simpleText || '';
              const views = vr.viewCountText?.simpleText || '';
              const publishedTime = vr.publishedTimeText?.simpleText || '';

              videos.push({
                videoId,
                title: videoTitle,
                thumbnail,
                duration,
                views,
                publishedTime
              });
            }
          }

          // Parse continuation token
          if (item.continuationItemRenderer) {
            newContinuationToken = item.continuationItemRenderer.continuationEndpoint?.continuationCommand?.token;
          }
        }

        continuationToken = newContinuationToken;
      } catch (err) {
        console.error(`Error fetching page ${pageCount}:`, err);
        break;
      }
    }

    const finalVideos = videos.slice(0, maxVideos);
    console.log(`Returning ${finalVideos.length} videos to client (scraped ${videos.length})`);

    res.json({
      channel: {
        title,
        avatar,
        banner,
        handle,
        subscribers: subscriberCount,
        videosCount: videoCount,
        url: channelUrl
      },
      videos: finalVideos
    });
  } catch (error) {
    console.error('Error fetching channel videos:', error);
    res.status(500).json({ error: error.message || 'An error occurred while fetching the channel.' });
  }
});

// Route to check audio languages for a video
app.get('/api/check-video', async (req, res) => {
  const videoId = req.query.videoId;
  if (!videoId) {
    return res.status(400).json({ error: 'Video ID is required' });
  }

  // Return cached result if available
  if (videoCache.has(videoId)) {
    return res.json(videoCache.get(videoId));
  }

  const url = `https://www.youtube.com/watch?v=${videoId}`;
  try {
    const response = await fetch(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        'Accept-Language': 'en-US,en;q=0.9'
      }
    });

    if (!response.ok) {
      throw new Error(`Failed to load video page. Status: ${response.status}`);
    }

    const html = await response.text();
    let dataStr = '';
    
    const regex = /ytInitialPlayerResponse\s*=\s*({.+?});/;
    const match = html.match(regex);
    if (!match) {
      const regexWindow = /window\[['"]ytInitialPlayerResponse['"]\]\s*=\s*({.+?});/;
      const matchWindow = html.match(regexWindow);
      if (!matchWindow) {
        // Fallback or error
        return res.json({ videoId, languages: [], originalLanguage: 'Unknown', error: 'No player response found' });
      }
      dataStr = matchWindow[1];
    } else {
      dataStr = match[1];
    }

    const playerResponse = JSON.parse(dataStr);

    // Extract audio tracks from formats
    const adaptiveFormats = playerResponse.streamingData?.adaptiveFormats || [];
    const languageSet = new Set();
    let originalLanguage = 'Unknown';

    adaptiveFormats.forEach(format => {
      if (format.audioTrack) {
        const displayName = format.audioTrack.displayName;
        if (displayName) {
          // Check if it is default
          if (format.audioTrack.audioIsDefault) {
            originalLanguage = displayName;
          }
          languageSet.add(displayName);
        }
      }
    });

    const languages = Array.from(languageSet);

    // Build the result
    const result = {
      videoId,
      languages,
      originalLanguage,
      isMultiLanguage: languages.length > 1
    };

    // Cache the result (prevent leak by clearing oldest elements if cache is full)
    if (videoCache.size >= MAX_CACHE_SIZE) {
      const firstKey = videoCache.keys().next().value;
      videoCache.delete(firstKey);
    }
    videoCache.set(videoId, result);

    res.json(result);
  } catch (error) {
    console.error(`Error checking video ${videoId}:`, error);
    res.json({ videoId, languages: [], originalLanguage: 'Unknown', error: error.message });
  }
});

// Fallback to serve the main HTML page for any non-API routes
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.listen(PORT, () => {
  console.log(`Server is running at http://localhost:${PORT}`);
});
