const SUPABASE_URL = 'https://withyxsrwyptymllxhci.supabase.co';
const SUPABASE_KEY = 'sb_publishable_kt5MwDskdkxKQRXDpoLZtA_wrMzh2vi';
const SITE_URL = 'https://amisa-studio.netlify.app';
const PAGE_SIZE = 1000;

function escapeXml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

exports.handler = async function () {
  try {
    const articles = [];
    let offset = 0;

    while (true) {
      const url = new URL('/rest/v1/articles', SUPABASE_URL);
      url.searchParams.set('select', 'slug');
      url.searchParams.set('status', 'eq.published');
      url.searchParams.set('order', 'published_at.asc');

      const response = await fetch(url, {
        headers: {
          apikey: SUPABASE_KEY,
          Authorization: `Bearer ${SUPABASE_KEY}`,
          Range: `${offset}-${offset + PAGE_SIZE - 1}`,
          'Range-Unit': 'items'
        }
      });

      if (!response.ok) {
        throw new Error(`Supabase request failed: ${response.status}`);
      }

      const page = await response.json();
      if (!Array.isArray(page)) {
        throw new Error('Supabase returned an unexpected response.');
      }

      articles.push(...page);
      if (page.length < PAGE_SIZE) break;
      offset += PAGE_SIZE;
    }

    const urls = [
      SITE_URL + '/',
      SITE_URL + '/about.html',
      SITE_URL + '/contact.html',
      SITE_URL + '/privacy.html',
      ...articles
        .filter(article => typeof article.slug === 'string' && article.slug.trim())
        .map(article => SITE_URL + '/articles/' + encodeURIComponent(article.slug.trim()))
    ];

    const xml = [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
      ...urls.map(loc => `  <url><loc>${escapeXml(loc)}</loc></url>`),
      '</urlset>'
    ].join('\n');

    return {
      statusCode: 200,
      headers: {
        'Content-Type': 'application/xml; charset=utf-8',
        'Cache-Control': 'public, max-age=300'
      },
      body: xml
    };
  } catch (error) {
    console.error('Sitemap generation failed:', error);
    return {
      statusCode: 500,
      headers: { 'Content-Type': 'text/plain; charset=utf-8' },
      body: 'Sitemap generation failed.'
    };
  }
};
