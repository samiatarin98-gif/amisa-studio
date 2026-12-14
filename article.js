
(function () {
  'use strict';

  const $ = id => document.getElementById(id);
  const STRUCTURED_PREFIX = 'AMISA_ARTICLE_V1:';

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

  function escapeHTML(value) {
    return String(value ?? '').replace(/[&<>"']/g, character => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;'
    })[character]);
  }

  function safeURL(value) {
    if (!value) return '';

    try {
      const url = new URL(value, window.location.origin);

      return ['http:', 'https:'].includes(url.protocol)
        ? url.href
        : '';
    } catch {
      return '';
    }
  }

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
      tag.setAttribute(property ? 'property' : 'name', name);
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

  function getPublicImage(db, path, bucket) {
    if (!path) return '';

    const directURL = safeURL(path);
    if (directURL) return directURL;

    const { data } = db.storage
      .from(bucket)
      .getPublicUrl(path);

    return data?.publicUrl || '';
  }

  function parseStructuredContent(content) {
    if (
      typeof content !== 'string' ||
      !content.startsWith(STRUCTURED_PREFIX)
    ) {
      return null;
    }

    try {
      const parsed = JSON.parse(
        content.slice(STRUCTURED_PREFIX.length)
      );

      if (
        parsed?.version !== 1 ||
        !Array.isArray(parsed.sections)
      ) {
        return null;
      }

      return parsed;
    } catch (error) {
      console.error('Could not read structured article:', error);
      return null;
    }
  }

  function uniqueIds(values) {
    return [...new Set(
      (Array.isArray(values) ? values : [])
        .filter(value =>
          typeof value === 'string' && value.trim()
        )
    )];
  }

  // Supports both the current productIds array
  // and older sections containing a single productId.
  function getSectionProductIds(section) {
    const ids = Array.isArray(section.productIds)
      ? [...section.productIds]
      : [];

    if (typeof section.productId === 'string') {
      ids.push(section.productId);
    }

    return uniqueIds(ids);
  }

  function reviewAnchor(productId) {
    return `amisa-review-${productId}`;
  }

  function recommendationAnchor(productId) {
    return `amisa-pick-${productId}`;
  }

  async function getProducts(db, sections) {
    const ids = [];

    sections.forEach(section => {
      if (
        section.type === 'recommendations' ||
        section.type === 'comparison' ||
        section.type === 'review'
      ) {
        ids.push(...getSectionProductIds(section));
      }
    });

    const productIds = uniqueIds(ids);

    if (!productIds.length) return new Map();

    const { data, error } = await db
      .from('products')
      .select(
        'id, name, description, image_path, image_url, affiliate_url, price, currency, category, status'
      )
      .in('id', productIds)
      .eq('status', 'published');

    if (error) throw error;

    return new Map((data || []).map(product => [
      product.id,
      product
    ]));
  }

  async function getRelatedArticles(db, sections) {
    const ids = [];

    sections.forEach(section => {
      if (section.type === 'further-research') {
        ids.push(...(section.articleIds || []));
      }
    });

    const articleIds = uniqueIds(ids);

    if (!articleIds.length) return new Map();

    const { data, error } = await db
      .from('articles')
      .select('id, title, slug, excerpt, image_path, status')
      .in('id', articleIds)
      .eq('status', 'published');

    if (error) throw error;

    return new Map((data || []).map(article => [
      article.id,
      article
    ]));
  }

  function productImage(db, product) {
    if (!product) return '';

    if (product.image_url) {
      const direct = safeURL(product.image_url);
      if (direct) return direct;
    }

    return getPublicImage(
      db,
      product.image_path,
      'product-images'
    );
  }

  function renderProductCard(
    db,
    product,
    label = '',
    anchor = ''
  ) {
    if (!product) return '';

    const name = escapeHTML(
      product.name || 'Recommended product'
    );

    const description = escapeHTML(
      product.description || ''
    );

    const price = product.price
      ? `${escapeHTML(product.currency || 'USD')} ${escapeHTML(product.price)}`
      : '';

    const image = productImage(db, product);
    const affiliateURL = safeURL(product.affiliate_url);

    return `
      <article
        class="amisa-product-card"
        ${anchor ? `id="${escapeHTML(anchor)}"` : ''}
      >
        ${label
          ? `<p class="amisa-product-label">${escapeHTML(label)}</p>`
          : ''}

        ${image ? `
          <div class="amisa-product-image-wrap">
            <img
              class="amisa-product-image"
              src="${escapeHTML(image)}"
              alt="${name}"
              loading="lazy"
            >
          </div>
        ` : ''}

        <div class="amisa-product-card-content">
          <h3>${name}</h3>

          ${description ? `<p>${description}</p>` : ''}

          ${price
            ? `<p class="amisa-product-price">${price}</p>`
            : ''}

          ${affiliateURL ? `
            <a
              class="amisa-product-link"
              href="${escapeHTML(affiliateURL)}"
              target="_blank"
              rel="nofollow sponsored noopener noreferrer"
            >View product</a>
          ` : ''}
        </div>
      </article>
    `;
  }

  function renderReview(db, section, products) {
    const product = products.get(section.productId);

    if (!product) return '';

    const anchor = reviewAnchor(product.id);

    const heading = escapeHTML(
      section.heading || product.name || 'Product review'
    );

    return `
      <section
        class="amisa-article-section amisa-review-section"
        id="${escapeHTML(anchor)}"
      >
        <h2>${heading}</h2>

        ${section.verdict ? `
          <p class="amisa-editorial-verdict">
            ${escapeHTML(section.verdict)}
          </p>
        ` : ''}

        ${renderProductCard(
          db,
          product,
          section.label || ''
        )}

        ${section.content ? `
          <div class="amisa-section-copy">
            ${cleanContent(section.content)}
          </div>
        ` : ''}
      </section>
    `;
  }

  function renderComparison(products) {
    if (!products.length) return '';

    const rows = products.map(product => `
      <tr>
        <td>${escapeHTML(product.name || '')}</td>
        <td>
          ${product.price
            ? `${escapeHTML(product.currency || 'USD')} ${escapeHTML(product.price)}`
            : '—'}
        </td>
        <td>${escapeHTML(product.category || '—')}</td>
        <td>${escapeHTML(product.description || '—')}</td>
      </tr>
    `).join('');

    return `
      <div class="amisa-comparison-wrap">
        <table class="amisa-comparison-table">
          <thead>
            <tr>
              <th>Product</th>
              <th>Price</th>
              <th>Category</th>
              <th>Details</th>
            </tr>
          </thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
    `;
  }

  function renderFurtherResearch(db, section, articles) {
    const selected = (section.articleIds || [])
      .map(id => articles.get(id))
      .filter(Boolean);

    if (!selected.length) return '';

    return `
      <section class="amisa-article-section amisa-further-research">
        <h2>${escapeHTML(
          section.heading || 'Further Research'
        )}</h2>

        <div class="amisa-related-grid">
          ${selected.map(article => {
            const image = getPublicImage(
              db,
              article.image_path,
              'article-images'
            );

            const url = `/articles/${encodeURIComponent(article.slug)}`;

            return `
              <a
                class="amisa-related-card"
                href="${escapeHTML(url)}"
              >
                ${image ? `
                  <img
                    src="${escapeHTML(image)}"
                    alt="${escapeHTML(article.title)}"
                    loading="lazy"
                  >
                ` : ''}

                <div class="amisa-related-card-content">
                  <h3>${escapeHTML(article.title || '')}</h3>

                  ${article.excerpt
                    ? `<p>${escapeHTML(article.excerpt)}</p>`
                    : ''}

                  <span>Read article</span>
                </div>
              </a>
            `;
          }).join('')}
        </div>
      </section>
    `;
  }

  function renderSection(
    db,
    section,
    products,
    articles,
    reviewedProductIds
  ) {
    const heading = section.heading
      ? `<h2>${escapeHTML(section.heading)}</h2>`
      : '';

    const copy = section.content
      ? `<div class="amisa-section-copy">${cleanContent(section.content)}</div>`
      : '';

    switch (section.type) {
      case 'intro':
      case 'methodology':
      case 'buying-advice':
      case 'custom':
        return `
          <section class="amisa-article-section amisa-section-${escapeHTML(section.type)}">
            ${heading}
            ${copy}
          </section>
        `;

      case 'recommendations': {
        const selected = getSectionProductIds(section)
          .map(id => products.get(id))
          .filter(Boolean);

        if (!selected.length) return '';

        return `
          <section class="amisa-article-section amisa-recommendations">
            ${heading || '<h2>Our recommendations</h2>'}
            ${copy}

            ${section.verdict ? `
              <p class="amisa-editorial-verdict">
                ${escapeHTML(section.verdict)}
              </p>
            ` : ''}

            <div class="amisa-product-grid">
              ${selected.map(product => {
                const anchor = reviewedProductIds.has(product.id)
                  ? ''
                  : recommendationAnchor(product.id);

                return renderProductCard(
                  db,
                  product,
                  section.label || '',
                  anchor
                );
              }).join('')}
            </div>
          </section>
        `;
      }

      case 'review':
        return renderReview(db, section, products);

      case 'comparison': {
        const selected = getSectionProductIds(section)
          .map(id => products.get(id))
          .filter(Boolean);

        if (!selected.length) return '';

        // Older editor versions may save comparison notes
        // in "verdict"; newer versions may use "content".
        const comparisonNotes = section.verdict || '';

        return `
          <section class="amisa-article-section amisa-comparison-section">
            ${heading || '<h2>Compare our picks</h2>'}

            ${comparisonNotes ? `
              <p class="amisa-editorial-verdict">
                ${escapeHTML(comparisonNotes)}
              </p>
            ` : ''}

            ${copy}

            ${renderComparison(selected)}
          </section>
        `;
      }

      case 'further-research':
        return renderFurtherResearch(db, section, articles);

      case 'advertisement':
        return `
          <section class="amisa-ad-placeholder">
            ${heading || '<h2>Advertisement</h2>'}
            <p>Advertisement space</p>
          </section>
        `;

      default:
        return '';
    }
  }

  function renderPicksDrawer(
    db,
    sections,
    products,
    reviewedProductIds
  ) {
    const picks = [];
    const seen = new Set();

    sections.forEach(section => {
      let ids = [];

      // The drawer lists recommendations and reviews,
      // not products appearing only in comparison tables.
      if (
        section.type === 'recommendations' ||
        section.type === 'review'
      ) {
        ids = getSectionProductIds(section);
      }

      ids.forEach(id => {
        const product = products.get(id);

        if (!product || seen.has(id)) return;

        seen.add(id);

        picks.push({
          product,
          label: section.label || ''
        });
      });
    });

    if (!picks.length) return;

    const drawer = document.createElement('aside');
    drawer.className = 'amisa-picks-drawer';

    drawer.innerHTML = `
      <button
        type="button"
        class="amisa-picks-toggle"
        aria-expanded="false"
        aria-controls="amisaPicksPanel"
      >See all our picks</button>

      <div
        class="amisa-picks-panel"
        id="amisaPicksPanel"
        hidden
      >
        <div class="amisa-picks-panel-header">
          <h2>Our picks</h2>
          <button
            type="button"
            class="amisa-picks-close"
            aria-label="Close picks"
          >×</button>
        </div>

        <div class="amisa-picks-list">
          ${picks.map(({ product, label }) => {
            const image = productImage(db, product);

            const anchor = reviewedProductIds.has(product.id)
              ? reviewAnchor(product.id)
              : recommendationAnchor(product.id);

            return `
              <a
                class="amisa-pick-item"
                href="#${escapeHTML(anchor)}"
              >
                ${image ? `
                  <img
                    src="${escapeHTML(image)}"
                    alt=""
                    loading="lazy"
                  >
                ` : ''}

                <span>
                  ${label
                    ? `<small>${escapeHTML(label)}</small>`
                    : ''}

                  <strong>${escapeHTML(product.name || '')}</strong>
                </span>
              </a>
            `;
          }).join('')}
        </div>
      </div>
    `;

    document.body.appendChild(drawer);

    const toggle = drawer.querySelector('.amisa-picks-toggle');
    const panel = drawer.querySelector('.amisa-picks-panel');
    const close = drawer.querySelector('.amisa-picks-close');

    function setOpen(open) {
      panel.hidden = !open;
      toggle.setAttribute('aria-expanded', String(open));
      drawer.classList.toggle('is-open', open);
    }

    toggle.addEventListener('click', () => {
      setOpen(panel.hidden);
    });

    close.addEventListener('click', () => {
      setOpen(false);
    });

    drawer.querySelectorAll('.amisa-pick-item').forEach(link => {
      link.addEventListener('click', () => {
        setOpen(false);
      });
    });
  }

  async function renderStructuredArticle(db, content) {
    const structured = parseStructuredContent(content);

    if (!structured) {
      $('articleBody').innerHTML = cleanContent(content);
      return;
    }

    const sections = structured.sections;

    const reviewedProductIds = new Set(
      sections
        .filter(section => section.type === 'review')
        .flatMap(section => getSectionProductIds(section))
    );

    const [products, articles] = await Promise.all([
      getProducts(db, sections),
      getRelatedArticles(db, sections)
    ]);

    $('articleBody').innerHTML = sections
      .map(section => renderSection(
        db,
        section,
        products,
        articles,
        reviewedProductIds
      ))
      .join('');

    renderPicksDrawer(
      db,
      sections,
      products,
      reviewedProductIds
    );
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
        .select(
          'title, slug, category, excerpt, content, image_path, status, published_at'
        )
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

      await renderStructuredArticle(
        db,
        article.content || ''
      );

      if (article.published_at) {
        const date = new Date(article.published_at);

        $('articleDate').textContent =
          Number.isNaN(date.getTime())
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
        const imageURL = getPublicImage(
          db,
          article.image_path,
          'article-images'
        );

        if (imageURL) {
          $('articleCover').src = imageURL;
          $('articleCover').alt = title;
          $('articleCover').hidden = false;

          setMeta('og:image', imageURL, true);
          setMeta('twitter:image', imageURL);
        } else {
          $('articleCover').hidden = true;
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
})();
