const RSS_URL = "https://rss.blog.naver.com/lthblog.xml";
const BLOG_URL = "https://blog.naver.com/lthblog";
const MAX_ITEMS = 6;

function decodeEntities(str) {
  return String(str || "")
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/&amp;/g, "&");
}

function getTagContent(xml, tagName) {
  const re = new RegExp(`<${tagName}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tagName}>`, "i");
  const match = xml.match(re);
  return match ? match[1].trim() : "";
}

function stripTags(html) {
  return decodeEntities(html)
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function extractThumbnail(itemXml, rawDescription) {
  const decodedDesc = decodeEntities(rawDescription);
  const imgMatch = decodedDesc.match(/<img[^>]+src=["'](https?:\/\/[^"']+)["']/i);
  if (imgMatch && imgMatch[1]) {
    return imgMatch[1];
  }

  const mediaMatch = itemXml.match(/<media:(?:thumbnail|content)[^>]+url=["'](https?:\/\/[^"']+)["']/i);
  if (mediaMatch && mediaMatch[1]) {
    return mediaMatch[1];
  }

  const encMatch = itemXml.match(/<enclosure[^>]+url=["'](https?:\/\/[^"']+)["'][^>]*type=["']image\//i);
  if (encMatch && encMatch[1]) {
    return encMatch[1];
  }

  return null;
}

function formatDate(pubDate) {
  if (!pubDate) return "";
  const d = new Date(pubDate);
  if (Number.isNaN(d.getTime())) return pubDate;

  const kst = new Date(d.getTime() + 9 * 60 * 60 * 1000);
  const y = kst.getUTCFullYear();
  const m = String(kst.getUTCMonth() + 1).padStart(2, "0");
  const day = String(kst.getUTCDate()).padStart(2, "0");
  return `${y}.${m}.${day}`;
}

function sanitizeUrl(url) {
  const clean = decodeEntities(url).trim();
  if (/^https?:\/\//i.test(clean)) return clean;
  return BLOG_URL;
}

function parseRss(xml) {
  const items = [];
  const itemMatches = xml.match(/<item\b[\s\S]*?<\/item>/gi) || [];

  for (const itemXml of itemMatches.slice(0, MAX_ITEMS)) {
    const title = stripTags(getTagContent(itemXml, "title"));
    const link = sanitizeUrl(getTagContent(itemXml, "link"));
    const pubDate = decodeEntities(getTagContent(itemXml, "pubDate")).trim();
    const rawDesc = getTagContent(itemXml, "description");
    const plainDesc = stripTags(rawDesc);
    const description =
      plainDesc.length > 110 ? `${plainDesc.slice(0, 110).trim()}…` : plainDesc;
    const thumbnail = extractThumbnail(itemXml, rawDesc);

    items.push({
      title,
      link,
      pubDate,
      date: formatDate(pubDate),
      description,
      thumbnail,
    });
  }

  return items;
}

function jsonResponse(payload, status, cacheControl) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": cacheControl,
    },
  });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === "/api/blog") {
      try {
        const res = await fetch(RSS_URL, {
          headers: {
            "User-Agent": "rocketpipe-site-blog-fetcher/1.0",
            Accept: "application/rss+xml, application/xml, text/xml;q=0.9, */*;q=0.8",
          },
          cf: {
            cacheTtl: 600,
            cacheEverything: true,
          },
        });

        if (!res.ok) {
          return jsonResponse(
            {
              ok: false,
              error: `RSS fetch failed (${res.status})`,
              blogUrl: BLOG_URL,
              items: [],
            },
            502,
            "public, max-age=60"
          );
        }

        const xml = await res.text();
        const items = parseRss(xml);

        return jsonResponse(
          {
            ok: true,
            blogUrl: BLOG_URL,
            items,
          },
          200,
          "public, max-age=300, s-maxage=600"
        );
      } catch (err) {
        return jsonResponse(
          {
            ok: false,
            error: "Failed to load Naver Blog RSS",
            blogUrl: BLOG_URL,
            items: [],
          },
          502,
          "public, max-age=60"
        );
      }
    }

    return env.ASSETS.fetch(request);
  },
};
