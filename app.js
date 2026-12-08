
const CATEGORIES = [
  ['Beauty & Skincare', '✧', 'Beauty, skincare and everyday care'],
  ['Fashion & Accessories', '◇', 'Clothing, bags and accessories'],
  ['Home Décor', '❀', 'Finishing touches for your space'],
  ['Home & Kitchen', '⌂', 'Useful finds for everyday living'],
  ['Electronics & Gadgets', '⌁', 'Technology and handy gadgets'],
  ['Jewellery', '✦', 'Jewellery and small details'],
  ['Lifestyle', '☼', 'Products for work, travel and leisure']
];

const $ = id => document.getElementById(id);

const configured = () => {
  const config = window.AMISA_CONFIG;

  return Boolean(
    config &&
    typeof config.supabaseUrl === 'string' &&
    config.supabaseUrl.startsWith('https://') &&
    typeof config.supabaseAnonKey === 'string' &&
    config.supabaseAnonKey.length > 20 &&
    !config.supabaseUrl.includes('PASTE_')
  );
};

function safe(s = '') {
  return String(s).replace(/[&<>"']/g, c => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  })[c]);
}

// VALIDATE EXTERNAL URLS
function safeUrl(value) {
  if (!value || typeof value !== 'string') return '';

  try {
    const url = new URL(value);

    if (url.protocol !== 'https:' && url.protocol !== 'http:') {
      return '';
    }

    return url.href;
  } catch {
    return '';
  }
}

// CATEGORY DISPLAY
function drawCategories() {
  $('categoriesGrid').innerHTML = CATEGORIES.map(([name, icon, desc]) =>
    `<button class="category" data-category="${safe(name)}">
      <span class="symbol">${icon}</span>
      <h3>${safe(name)}</h3>
      <p>${safe(desc)}</p>
    </button>`
  ).join('');

  $('categoryFilter').innerHTML =
    '<option value="all">All categories</option>' +
    CATEGORIES.map(c => `<option value="${safe(c[0])}">${safe(c[0])}</option>`).join('');

  document.querySelectorAll('[data-category]').forEach(button => {
    button.addEventListener('click', () => {
      $('categoryFilter').value = button.dataset.category;
      renderProducts();
    });
  });
}

// PRODUCT DISPLAY
let allProducts = [];

function renderProducts() {
  const q = $('search').value.toLowerCase();
  const cat = $('categoryFilter').value;

  const rows = allProducts.filter(p =>
    (cat === 'all' || p.category === cat) &&
    `${p.name || ''} ${p.description || ''} ${p.category || ''}`
      .toLowerCase()
      .includes(q)
  );

  $('productsGrid').innerHTML = rows.length
    ? rows.map(p => {
        const imageUrl = safeUrl(p.image_url);
        const productUrl = safeUrl(p.affiliate_url);

        return `
          <article class="product-card">
            <div class="product-image">
              ${imageUrl
                ? `<img src="${safe(imageUrl)}" alt="${safe(p.name)}" loading="lazy">`
                : '✧'}
            </div>
            <div class="product-body">
              <span class="tag">${safe(p.category)}</span>
              <h3>${safe(p.name)}</h3>
              <p>${safe(p.description)}</p>
              <div class="product-foot">
                <span class="price">${safe(p.price || 'See retailer')}</span>
                ${productUrl
                  ? `<a class="button" href="${safe(productUrl)}"
                       target="_blank" rel="sponsored nofollow noopener">Shop now</a>`
                  : '<span class="price">Link unavailable</span>'}
              </div>
            </div>
          </article>
        `;
      }).join('')
    : '<div class="empty">No products have been added to this collection yet. Please check back soon.</div>';
}

async function loadProducts(db) {
  try {
    const { data, error } = await db
      .from('products')
      .select('*')
      .order('created_at', { ascending: false });

    if (error) throw error;

    allProducts = data || [];
    renderProducts();

  } catch (error) {
    $('productsGrid').innerHTML =
      '<div class="empty">Products could not be loaded right now. Please try again later.</div>';

    console.error('Product loading error:', error);
  }
}

// ARTICLE DISPLAY
function articleImageUrl(db, path) {
  if (!path) return '';

  try {
    const result = db.storage
      .from('article-images')
      .getPublicUrl(path);

    return safeUrl(result?.data?.publicUrl || '');
  } catch (error) {
    console.error('Article image error:', error);
    return '';
  }
}

function renderArticles(db, articles) {
  const grid = $('articlesGrid');

  if (!articles.length) {
    grid.innerHTML =
      '<div class="empty">Our guides and articles are coming soon. Please check back!</div>';
    return;
  }

  grid.innerHTML = articles.map(article => {
    const imageUrl = articleImageUrl(db, article.image_path);

    const date = article.published_at
      ? new Date(article.published_at)
      : new Date(article.created_at);

    const dateText = !Number.isNaN(date.getTime())
      ? date.toLocaleDateString('en', {
          year: 'numeric',
          month: 'long',
          day: 'numeric'
        })
      : '';

    const articleUrl = `/article.html?slug=${encodeURIComponent(article.slug || '')}`;

    return `
      <article class="article-card">
        <a class="article-card-image"
           href="${articleUrl}"
           aria-label="Read ${safe(article.title)}">
          ${imageUrl
            ? `<img src="${safe(imageUrl)}" alt="${safe(article.title)}" loading="lazy">`
            : '<span>✧</span>'}
        </a>

        <div class="article-card-body">
          <span class="tag">${safe(article.category || 'Lifestyle')}</span>
          <h3>${safe(article.title)}</h3>
          <p>${safe(article.excerpt || '')}</p>
          <div class="article-card-footer">
            <small>${safe(dateText)}</small>
            <a href="${articleUrl}">Read the guide →</a>
          </div>
        </div>
      </article>
    `;
  }).join('');
}

async function loadArticles(db) {
  const grid = $('articlesGrid');

  try {
    const { data, error } = await db
      .from('articles')
      .select('id,title,slug,category,excerpt,image_path,created_at,published_at')
      .eq('status', 'published')
      .order('published_at', { ascending: false })
      .limit(6);

    if (error) throw error;

    renderArticles(db, data || []);

  } catch (error) {
    grid.innerHTML =
      '<div class="empty">Our guides could not be loaded right now. Please try again later.</div>';

    console.error('Article loading error:', error);
  }
}

// INITIALIZE WEBSITE
async function initializeWebsite() {
  drawCategories();

  $('search').addEventListener('input', renderProducts);
  $('categoryFilter').addEventListener('change', renderProducts);

  $('year').textContent = new Date().getFullYear();

  if (!configured()) {
    $('productsGrid').innerHTML =
      '<div class="empty">Amisa Studio is being prepared. Product collections will appear here soon.</div>';

    $('articlesGrid').innerHTML =
      '<div class="empty">Our guides and articles are coming soon.</div>';

    return;
  }

  if (!window.supabase || typeof window.supabase.createClient !== 'function') {
    $('productsGrid').innerHTML =
      '<div class="empty">Product collections could not be loaded right now. Please try again later.</div>';

    $('articlesGrid').innerHTML =
      '<div class="empty">Our guides could not be loaded right now. Please try again later.</div>';

    console.error('Supabase library is unavailable.');
    return;
  }

  try {
    const db = window.supabase.createClient(
      window.AMISA_CONFIG.supabaseUrl,
      window.AMISA_CONFIG.supabaseAnonKey
    );

    await Promise.all([
      loadProducts(db),
      loadArticles(db)
    ]);

  } catch (error) {
    $('productsGrid').innerHTML =
      '<div class="empty">Products could not be loaded right now. Please try again later.</div>';

    $('articlesGrid').innerHTML =
      '<div class="empty">Our guides could not be loaded right now. Please try again later.</div>';

    console.error('Website initialization error:', error);
  }
}

initializeWebsite();
