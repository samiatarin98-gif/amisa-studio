
const $ = id => document.getElementById(id);

const configured = () => {
  const config = window.AMISA_CONFIG;

  return (
    typeof config?.supabaseUrl === 'string' &&
    config.supabaseUrl.startsWith('https://') &&
    typeof config.supabaseAnonKey === 'string' &&
    config.supabaseAnonKey.length > 20 &&
    !config.supabaseUrl.includes('PASTE_')
  );
};

function cleanContent(html) {
  const allowed = new Set([
    'P', 'H2', 'H3', 'STRONG', 'B', 'EM', 'I',
    'UL', 'OL', 'LI', 'A', 'BLOCKQUOTE', 'BR'
  ]);

  const blocked = new Set([
    'SCRIPT', 'STYLE', 'IFRAME', 'OBJECT', 'EMBED',
    'SVG', 'MATH', 'TEMPLATE', 'NOSCRIPT', 'FORM',
    'INPUT', 'BUTTON', 'TEXTAREA', 'SELECT', 'OPTION',
    'VIDEO', 'AUDIO', 'SOURCE', 'CANVAS', 'LINK',
    'META', 'BASE'
  ]);

  const doc = new DOMParser().parseFromString(
    html || '',
    'text/html'
  );

  function cleanNode(node) {
    if (node.nodeType === Node.COMMENT_NODE) {
      node.remove();
      return;
    }

    if (node.nodeType !== Node.ELEMENT_NODE) return;

    if (blocked.has(node.tagName)) {
      node.remove();
      return;
    }

    // Clean children before unwrapping unsupported elements.
    [...node.childNodes].forEach(cleanNode);

    if (!allowed.has(node.tagName)) {
      node.replaceWith(...node.childNodes);
      return;
    }

    [...node.attributes].forEach(attribute => {
      if (node.tagName !== 'A' || attribute.name !== 'href') {
        node.removeAttribute(attribute.name);
      }
    });

    if (node.tagName === 'A') {
      const href = node.getAttribute('href') || '';

      try {
        const url = new URL(href, window.location.origin);

        if (!['http:', 'https:', 'mailto:'].includes(url.protocol)) {
          node.removeAttribute('href');
        } else {
          node.setAttribute('href', url.href);
          node.setAttribute('target', '_blank');
          node.setAttribute('rel', 'noopener noreferrer');
        }
      } catch {
        node.removeAttribute('href');
      }
    }
  }

  [...doc.body.childNodes].forEach(cleanNode);

  return doc.body.innerHTML;
}

function setMeta(name, content, property = false) {
  const selector = property
    ? `meta[property="${name}"]`
    : `meta[name="${name}"]`;

  let tag = document.querySelector(selector);

  if (!tag) {
    tag = document.createElement('meta');

    if (property) {
      tag.setAttribute('property', name);
    } else {
      tag.setAttribute('name', name);
    }

    document.head.appendChild(tag);
  }

  tag.setAttribute('content', content);
}

function setCanonical(url) {
  let tag = document.querySelector('link[rel="canonical"]');

  if (!tag) {
    tag = document.createElement('link');
    tag.setAttribute('rel', 'canonical');
    document.head.appendChild(tag);
  }

  tag.setAttribute('href', url);
}

function showNotFound() {
  $('articleLoading').hidden = true;
  $('articleContent').hidden = true;
  $('articleError').hidden = false;

  document.title = 'Article not found | Amisa Studio';
}

async function loadArticle() {
  $('year').textContent = new Date().getFullYear();

  const params = new URLSearchParams(window.location.search);
  const pathParts = window.location.pathname
    .split('/')
    .filter(Boolean);

  const slug = params.get('slug') ||
    (pathParts[0] === 'articles' ? pathParts[1] : null);

  if (!slug || !configured()) {
    showNotFound();
    return;
  }

  try {
    const db = window.supabase.createClient(
      window.AMISA_CONFIG.supabaseUrl,
      window.AMISA_CONFIG.supabaseAnonKey
    );

    const { data: article, error } = await db
      .from('articles')
      .select('title, slug, category, excerpt, content, image_path, status, published_at')
      .eq('slug', slug)
      .eq('status', 'published')
      .maybeSingle();

    if (error) throw error;

    if (!article) {
      showNotFound();
      return;
    }

    const title = article.title || 'Amisa Studio Guide';
    const description = article.excerpt ||
      `Read ${title} at Amisa Studio for helpful ideas and practical inspiration.`;

    const category = article.category || 'Lifestyle';

    document.title = `${title} | Amisa Studio`;

    setMeta('description', description);
    setMeta('og:title', title, true);
    setMeta('og:description', description, true);
    setMeta('og:type', 'article', true);
    setMeta('og:site_name', 'Amisa Studio', true);
    setMeta('og:url', window.location.href, true);

    setMeta('twitter:card', 'summary_large_image');
    setMeta('twitter:title', title);
    setMeta('twitter:description', description);

    setCanonical(window.location.href);

    $('articleTitle').textContent = title;
    $('articleExcerpt').textContent = article.excerpt || '';
    $('articleCategory').textContent = category;
    $('articleBody').innerHTML = cleanContent(article.content);

    if (article.published_at) {
      const date = new Date(article.published_at);

      $('articleDate').textContent = Number.isNaN(date.getTime())
        ? ''
        : `Published ${date.toLocaleDateString('en', {
            year: 'numeric',
            month: 'long',
            day: 'numeric'
          })}`;
    } else {
      $('articleDate').textContent = '';
    }

    if (article.image_path) {
      const { data } = db.storage
        .from('article-images')
        .getPublicUrl(article.image_path);

      if (data?.publicUrl) {
        $('articleCover').src = data.publicUrl;
        $('articleCover').alt = title;
        $('articleCover').hidden = false;

        setMeta('og:image', data.publicUrl, true);
        setMeta('twitter:image', data.publicUrl);
      }
    } else {
      $('articleCover').hidden = true;
    }

    $('articleLoading').hidden = true;
    $('articleError').hidden = true;
    $('articleContent').hidden = false;

  } catch (error) {
    console.error('Article loading error:', error);
    showNotFound();
  }
}

loadArticle();
