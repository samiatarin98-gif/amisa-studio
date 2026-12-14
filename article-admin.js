
"use strict";

const $ = id => document.getElementById(id);

let db = null;
let articles = [];
let products = [];
let categories = [];
let editingImage = "";
let editingProductImage = "";
let editingProductImageUrl = "";
let sectionCounter = 0;

const CONTENT_MARKER = "AMISA_ARTICLE_V1:";

const configured = () => {
  const config = window.AMISA_CONFIG;

  return (
    typeof config?.supabaseUrl === "string" &&
    config.supabaseUrl.startsWith("https://") &&
    typeof config.supabaseAnonKey === "string" &&
    config.supabaseAnonKey.length > 20 &&
    !config.supabaseUrl.includes("PASTE_")
  );
};

function message(id, text) {
  const element = $(id);
  if (element) element.textContent = text || "";
}

function escapeHTML(value = "") {
  return String(value).replace(/[&<>"']/g, char => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[char]);
}

function makeSlug(title) {
  return title
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}

function cleanContent(html = "") {
  const allowed = new Set([
    "P", "H2", "H3", "STRONG", "B", "EM", "I",
    "UL", "OL", "LI", "A", "BLOCKQUOTE", "BR"
  ]);

  const blocked = new Set([
    "SCRIPT", "STYLE", "IFRAME", "OBJECT", "EMBED",
    "SVG", "MATH", "TEMPLATE", "NOSCRIPT", "FORM",
    "INPUT", "BUTTON", "TEXTAREA", "SELECT", "OPTION",
    "VIDEO", "AUDIO", "SOURCE", "CANVAS", "LINK",
    "META", "BASE"
  ]);

  const doc = new DOMParser().parseFromString(html, "text/html");

  function cleanNode(node) {
    [...node.childNodes].forEach(child => {
      if (child.nodeType === Node.COMMENT_NODE) {
        child.remove();
        return;
      }

      if (child.nodeType !== Node.ELEMENT_NODE) return;

      if (blocked.has(child.tagName)) {
        child.remove();
        return;
      }

      cleanNode(child);

      if (!allowed.has(child.tagName)) {
        child.replaceWith(...child.childNodes);
        return;
      }

      [...child.attributes].forEach(attribute => {
        if (child.tagName !== "A" || attribute.name !== "href") {
          child.removeAttribute(attribute.name);
        }
      });

      if (child.tagName === "A") {
        const href = child.getAttribute("href") || "";

        try {
          const url = new URL(href, window.location.origin);

          if (!["http:", "https:", "mailto:"].includes(url.protocol)) {
            child.removeAttribute("href");
          } else {
            child.setAttribute("href", url.href);
            child.setAttribute("target", "_blank");
            child.setAttribute("rel", "noopener noreferrer");
          }
        } catch {
          child.removeAttribute("href");
        }
      }
    });
  }

  cleanNode(doc.body);
  return doc.body.innerHTML;
}

function safeHttpUrl(value) {
  try {
    const url = new URL(value);
    return ["http:", "https:"].includes(url.protocol)
      ? url.href
      : "";
  } catch {
    return "";
  }
}

function getImageUrl(path, bucket = "article-images") {
  if (!path || !db) return "";

  return db.storage
    .from(bucket)
    .getPublicUrl(path).data.publicUrl;
}

/* --------------------------------------------------
   LOGIN AND SESSION
-------------------------------------------------- */

async function checkSession() {
  if (!configured()) {
    message("loginMessage", "Website configuration could not be loaded.");
    return;
  }

  db = window.supabase.createClient(
    window.AMISA_CONFIG.supabaseUrl,
    window.AMISA_CONFIG.supabaseAnonKey
  );

  const { data, error } = await db.auth.getSession();

  if (error) {
    message("loginMessage", "Could not check your login session.");
    return;
  }

  if (data.session) {
    await showDashboard();
  }
}

async function showDashboard() {
  $("loginPanel").hidden = true;
  $("dashboard").hidden = false;

  await Promise.all([
    loadArticles(),
    loadProducts(),
    loadCategories()
  ]);
}

$("loginForm").addEventListener("submit", async event => {
  event.preventDefault();

  if (!db) {
    message("loginMessage", "Website configuration is not ready. Refresh the page.");
    return;
  }

  message("loginMessage", "Signing in...");

  const { error } = await db.auth.signInWithPassword({
    email: $("email").value.trim(),
    password: $("password").value
  });

  if (error) {
    message("loginMessage", "Login failed. Check your email and password.");
    return;
  }

  message("loginMessage", "");
  await showDashboard();
});

$("logout").addEventListener("click", async () => {
  if (db) await db.auth.signOut();

  $("dashboard").hidden = true;
  $("loginPanel").hidden = false;
  $("password").value = "";

  message("loginMessage", "You have signed out.");
});

/* --------------------------------------------------
   WORKSPACE NAVIGATION
-------------------------------------------------- */

function showView(viewId) {
  document.querySelectorAll(".editor-view").forEach(view => {
    view.hidden = view.id !== viewId;
  });

  document.querySelectorAll(".editor-nav-item").forEach(button => {
    button.classList.toggle(
      "active",
      button.dataset.view === viewId
    );
  });

  window.scrollTo({ top: 0, behavior: "smooth" });
}

document.querySelectorAll(".editor-nav-item").forEach(button => {
  button.addEventListener("click", () => {
    showView(button.dataset.view);
  });
});

$("newArticleButton").addEventListener("click", () => {
  resetForm();
  showView("editorView");
});

$("backToArticlesButton").addEventListener("click", () => {
  showView("articlesView");
});

/* --------------------------------------------------
   LOAD ARTICLES
-------------------------------------------------- */

async function loadArticles() {
  message("articleListMessage", "Loading articles...");

  const { data, error } = await db
    .from("articles")
    .select("*")
    .order("created_at", { ascending: false });

  if (error) {
    message("articleListMessage", "Could not load articles: " + error.message);
    return;
  }

  articles = data || [];
  renderArticles();
  message("articleListMessage", "");
}

function renderArticles() {
  const container = $("articleList");

  $("articleCount").textContent =
    `${articles.length} article${articles.length === 1 ? "" : "s"}`;

  if (!articles.length) {
    container.innerHTML = "<p>No articles yet.</p>";
    return;
  }

  container.innerHTML = articles.map(article => `
    <article class="admin-item editor-article-item">
      ${article.image_path
        ? `<img class="admin-thumb" src="${escapeHTML(getImageUrl(article.image_path))}" alt="">`
        : ""}
      <div class="admin-info">
        <strong>${escapeHTML(article.title)}</strong>
        <small>
          ${escapeHTML(article.category || "Lifestyle")}
          · ${escapeHTML(article.status || "draft")}
        </small>
        <small>/articles/${escapeHTML(article.slug)}</small>
      </div>
      <div class="admin-actions">
        <button type="button" data-edit-article="${escapeHTML(article.id)}">
          Edit
        </button>
        <button type="button" data-delete-article="${escapeHTML(article.id)}">
          Delete
        </button>
      </div>
    </article>
  `).join("");

  container.querySelectorAll("[data-edit-article]").forEach(button => {
    button.addEventListener("click", () => {
      editArticle(button.dataset.editArticle);
    });
  });

  container.querySelectorAll("[data-delete-article]").forEach(button => {
    button.addEventListener("click", () => {
      deleteArticle(button.dataset.deleteArticle);
    });
  });
}

/* --------------------------------------------------
   CATEGORY LIBRARY
-------------------------------------------------- */

async function loadCategories() {
  const { data, error } = await db
    .from("categories")
    .select("id,name,slug,is_active")
    .order("name");

  if (error) {
    message("categoryMessage", "Could not load categories: " + error.message);
    return;
  }

  categories = data || [];
  renderCategories();
  populateCategorySelects();
}

function renderCategories() {
  const container = $("categoryList");

  if (!categories.length) {
    container.innerHTML = "<p>No categories found.</p>";
    return;
  }

  container.innerHTML = `
    <h2>Existing categories</h2>
    ${categories.map(category => `
      <div class="admin-item">
        <div class="admin-info">
          <strong>${escapeHTML(category.name)}</strong>
          <small>${escapeHTML(category.slug)}</small>
        </div>
        <small>${category.is_active ? "Active" : "Inactive"}</small>
      </div>
    `).join("")}
  `;
}

function populateCategorySelects() {
  const articleSelect = $("category");
  const productSelect = $("productCategory");

  const previousArticle = articleSelect.value;
  const previousProduct = productSelect.value;

  const active = categories.filter(item => item.is_active);

  if (!active.length) return;

  articleSelect.innerHTML = active.map(item => `
    <option value="${escapeHTML(item.name)}">
      ${escapeHTML(item.name)}
    </option>
  `).join("");

  productSelect.innerHTML = active.map(item => `
    <option value="${escapeHTML(item.id)}">
      ${escapeHTML(item.name)}
    </option>
  `).join("");

  if (active.some(item => item.name === previousArticle)) {
    articleSelect.value = previousArticle;
  }

  if (active.some(item => item.id === previousProduct)) {
    productSelect.value = previousProduct;
  }
}

/* --------------------------------------------------
   PRODUCT LIBRARY
-------------------------------------------------- */

async function loadProducts() {
  message("productListMessage", "Loading products...");

  const { data, error } = await db
    .from("products")
    .select("*")
    .order("created_at", { ascending: false });

  if (error) {
    message("productListMessage", "Could not load products: " + error.message);
    return;
  }

  products = data || [];
  renderProducts();
  message("productListMessage", "");
}

function renderProducts() {
  const container = $("productList");

  if (!products.length) {
    container.innerHTML = "<p>No products yet. Add your first product.</p>";
    return;
  }

  container.innerHTML = products.map(product => {
    const image = product.image_path
      ? getImageUrl(product.image_path, "product-images")
      : product.image_url || "";

    return `
      <article class="admin-item editor-product-item">
        ${image
          ? `<img class="admin-thumb" src="${escapeHTML(image)}" alt="">`
          : ""}
        <div class="admin-info">
          <strong>${escapeHTML(product.name)}</strong>
          <small>${escapeHTML(product.category || "Lifestyle")}</small>
          <small>
            ${escapeHTML(product.price || "")}
            ${escapeHTML(product.currency || "")}
            · ${escapeHTML(product.status || "draft")}
          </small>
        </div>
        <button type="button" data-edit-product="${escapeHTML(product.id)}">
          Edit
        </button>
      </article>
    `;
  }).join("");

  container.querySelectorAll("[data-edit-product]").forEach(button => {
    button.addEventListener("click", () => {
      editProduct(button.dataset.editProduct);
    });
  });
}

$("newProductButton").addEventListener("click", () => {
  resetProductForm();
  $("productFormPanel").hidden = false;
  $("productName").focus();
});

$("cancelProductButton").addEventListener("click", resetProductForm);

function resetProductForm() {
  $("productForm").reset();
  $("productId").value = "";
  $("productCurrency").value = "USD";
  $("productStatus").value = "draft";
  $("productFeatured").checked = false;
  $("productImage").value = "";

  editingProductImage = "";
  editingProductImageUrl = "";

  $("productFormHeading").textContent = "Add a product";
  $("productFormPanel").hidden = true;

  message("productFormMessage", "");
}

function editProduct(id) {
  const product = products.find(item => String(item.id) === String(id));
  if (!product) return;

  $("productId").value = product.id;
  $("productName").value = product.name || "";
  $("productDescription").value = product.description || "";
  $("productPrice").value = product.price || "";
  $("productCurrency").value = product.currency || "USD";
  $("productAffiliateUrl").value = product.affiliate_url || "";
  $("productStatus").value = product.status || "draft";
  $("productFeatured").checked = Boolean(product.is_featured);

  const category = categories.find(item =>
    item.id === product.category_id
  );

  if (category) {
    $("productCategory").value = category.id;
  } else if (product.category) {
    const matchingCategory = categories.find(item =>
      item.name === product.category
    );

    if (matchingCategory) {
      $("productCategory").value = matchingCategory.id;
    }
  }

  editingProductImage = product.image_path || "";
  editingProductImageUrl = product.image_url || "";

  $("productImage").value = "";
  $("productFormHeading").textContent = "Edit product";
  $("productFormPanel").hidden = false;

  showView("productsView");
  window.scrollTo({ top: 0, behavior: "smooth" });
}

async function uploadProductImage(file) {
  if (!file) return editingProductImage;

  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
    throw new Error("Please choose a JPG, PNG or WebP product image.");
  }

  if (file.size > 5 * 1024 * 1024) {
    throw new Error("Please choose an image smaller than 5 MB.");
  }

  const extension = file.name.split(".").pop().toLowerCase();
  const path = `${crypto.randomUUID()}.${extension}`;

  const { error } = await db.storage
    .from("product-images")
    .upload(path, file, {
      upsert: false,
      contentType: file.type
    });

  if (error) throw error;

  return path;
}

$("productForm").addEventListener("submit", async event => {
  event.preventDefault();

  const name = $("productName").value.trim();
  const affiliateUrl = safeHttpUrl(
    $("productAffiliateUrl").value.trim()
  );

  if (!name || !affiliateUrl) {
    message("productFormMessage", "Enter a product name and a valid retailer URL.");
    return;
  }

  const categoryId = $("productCategory").value;
  const category = categories.find(item => item.id === categoryId);

  $("saveProductButton").disabled = true;
  message("productFormMessage", "Saving product...");

  try {
    const imagePath = await uploadProductImage(
      $("productImage").files[0]
    );

    const row = {
      name,
      description: $("productDescription").value.trim() || null,
      category_id: category?.id || null,
      category: category?.name || "Lifestyle",
      affiliate_url: affiliateUrl,
      price: $("productPrice").value.trim(),
      currency: $("productCurrency").value.trim().toUpperCase() || "USD",
      status: $("productStatus").value,
      is_featured: $("productFeatured").checked,
      image_path: imagePath || null,
      image_url: imagePath
        ? getImageUrl(imagePath, "product-images")
        : editingProductImageUrl
    };

    const id = $("productId").value;

    const result = id
      ? await db.from("products").update({
          ...row,
          updated_at: new Date().toISOString()
        }).eq("id", id)
      : await db.from("products").insert(row);

    if (result.error) throw result.error;

    message("productFormMessage", "Product saved successfully.");

    resetProductForm();
    await loadProducts();

  } catch (error) {
    message("productFormMessage", "Could not save product: " + error.message);
  } finally {
    $("saveProductButton").disabled = false;
  }
});

/* --------------------------------------------------
   SECTION BUILDER
-------------------------------------------------- */

const sectionNames = {
  intro: "Introduction",
  methodology: "Research & methodology",
  recommendations: "Our recommendations",
  review: "Product review",
  comparison: "Product comparison",
  "buying-advice": "Buying advice",
  "further-research": "Further Research",
  advertisement: "Advertisement",
  custom: "Custom section"
};

function getSectionProducts() {
  return products.filter(item => item.status === "published");
}

function productOptions(selected = "") {
  return getSectionProducts().map(product => `
    <option value="${escapeHTML(product.id)}"
      ${String(selected) === String(product.id) ? "selected" : ""}>
      ${escapeHTML(product.name)}
    </option>
  `).join("");
}

function productCheckboxes(selected = []) {
  const selectedIds = (Array.isArray(selected) ? selected : [])
    .map(String);

  return getSectionProducts().map(product => `
    <label class="editor-checkbox-label">
      <input
        type="checkbox"
        class="section-product-check"
        value="${escapeHTML(product.id)}"
        ${selectedIds.includes(String(product.id)) ? "checked" : ""}
      >
      ${escapeHTML(product.name)}
    </label>
  `).join("");
}

function articleCheckboxes(selected = []) {
  const selectedIds = (Array.isArray(selected) ? selected : [])
    .map(String);

  return articles
    .filter(item =>
      item.status === "published" &&
      String(item.id) !== String($("articleId").value)
    )
    .map(article => `
      <label class="editor-checkbox-label">
        <input
          type="checkbox"
          class="section-article-check"
          value="${escapeHTML(article.id)}"
          ${selectedIds.includes(String(article.id)) ? "checked" : ""}
        >
        ${escapeHTML(article.title)}
      </label>
    `).join("");
}

function addSection(type, data = {}) {
  if (!sectionNames[type]) return;

  const container = $("sectionList");
  const empty = container.querySelector(".editor-empty-sections");

  if (empty) empty.remove();

  const id = `section-${++sectionCounter}`;
  const heading = data.heading || sectionNames[type];

  let fields = "";

  if (["intro", "methodology", "buying-advice", "custom"].includes(type)) {
    fields = `
      <label>Section heading</label>
      <input class="section-heading" type="text"
        value="${escapeHTML(heading)}">

      <label>Section content</label>
      <div class="section-richtext"
        contenteditable="true"
        role="textbox"
        aria-multiline="true">${cleanContent(data.content || "")}</div>
    `;
  }

  if (type === "recommendations") {
    const selectedProducts = data.productIds ||
      (data.productId ? [data.productId] : []);

    fields = `
      <label>Section heading</label>
      <input class="section-heading" type="text"
        value="${escapeHTML(heading)}">

      <label>Select recommended products</label>
      <div class="section-product-checks">
        ${productCheckboxes(selectedProducts)}
      </div>

      <label>Recommendation label</label>
      <select class="section-label">
        ${["Top Pick", "Best Value", "Best Overall", "Also Great", "Budget Pick", "Alternative"]
          .map(label => `
            <option ${data.label === label ? "selected" : ""}>
              ${label}
            </option>
          `).join("")}
      </select>

      <label>Editorial verdict</label>
      <textarea class="section-verdict" rows="3"
        placeholder="Explain why these products are worth considering.">${escapeHTML(data.verdict || "")}</textarea>
    `;
  }

  if (type === "review") {
    fields = `
      <label>Section heading</label>
      <input class="section-heading" type="text"
        value="${escapeHTML(heading)}">

      <label>Product</label>
      <select class="section-product">
        <option value="">Choose a published product</option>
        ${productOptions(data.productId || "")}
      </select>

      <label>Recommendation label</label>
      <select class="section-label">
        ${["Top Pick", "Best Value", "Best Overall", "Also Great", "Budget Pick", "Alternative"]
          .map(label => `
            <option ${data.label === label ? "selected" : ""}>
              ${label}
            </option>
          `).join("")}
      </select>

      <label>Editorial verdict</label>
      <textarea class="section-verdict" rows="3"
        placeholder="Explain why this product is worth considering.">${escapeHTML(data.verdict || "")}</textarea>

      <label>Review content</label>
      <div class="section-richtext"
        contenteditable="true"
        role="textbox"
        aria-multiline="true">${cleanContent(data.content || "")}</div>
    `;
  }

  if (type === "comparison") {
    fields = `
      <label>Section heading</label>
      <input class="section-heading" type="text"
        value="${escapeHTML(heading)}">

      <p>Select the products to include in the comparison.</p>
      <div class="section-product-checks">
        ${productCheckboxes(data.productIds || [])}
      </div>

      <label>Comparison notes</label>
      <textarea class="section-verdict" rows="3"
        placeholder="Explain the key differences between these products.">${escapeHTML(data.verdict || data.content || "")}</textarea>
    `;
  }

  if (type === "further-research") {
    fields = `
      <label>Section heading</label>
      <input class="section-heading" type="text"
        value="${escapeHTML(heading)}">

      <p>Select published articles to recommend.</p>
      <div class="section-article-checks">
        ${articleCheckboxes(data.articleIds || [])}
      </div>
    `;
  }

  if (type === "advertisement") {
    fields = `
      <label>Placement label</label>
      <input class="section-heading" type="text"
        value="${escapeHTML(heading)}">

      <label>Advertisement note</label>
      <textarea class="section-verdict" rows="3"
        placeholder="Add an optional advertising note or placement instructions.">${escapeHTML(data.verdict || "")}</textarea>

      <p class="editor-field-help">
        This creates a placeholder only. It does not load third-party advertisements.
      </p>
    `;
  }

  const card = document.createElement("article");
  card.className = "editor-section-card";
  card.dataset.sectionId = id;
  card.dataset.sectionType = type;

  card.innerHTML = `
    <div class="editor-section-heading">
      <div>
        <span class="editor-eyebrow">${escapeHTML(sectionNames[type])}</span>
      </div>

      <div class="editor-section-actions">
        <button type="button" data-move-up aria-label="Move section up">↑</button>
        <button type="button" data-move-down aria-label="Move section down">↓</button>
        <button type="button" data-remove-section>Remove</button>
      </div>
    </div>

    <div class="editor-section-fields">
      ${fields}
    </div>
  `;

  container.appendChild(card);

  card.querySelector("[data-remove-section]").addEventListener("click", () => {
    card.remove();
    showEmptySections();
  });

  card.querySelector("[data-move-up]").addEventListener("click", () => {
    const previous = card.previousElementSibling;
    if (previous) container.insertBefore(card, previous);
  });

  card.querySelector("[data-move-down]").addEventListener("click", () => {
    const next = card.nextElementSibling;
    if (next) container.insertBefore(next, card);
  });
}

function showEmptySections() {
  const container = $("sectionList");

  if (!container.children.length) {
    container.innerHTML = `
      <div class="editor-empty-sections">
        <p>Your article sections will appear here.</p>
        <small>Choose a section above to begin building your article.</small>
      </div>
    `;
  }
}

document.querySelectorAll("[data-add-section]").forEach(button => {
  button.addEventListener("click", () => {
    addSection(button.dataset.addSection);
  });
});

function readSections() {
  return [...$("sectionList").querySelectorAll(".editor-section-card")]
    .map(card => {
      const type = card.dataset.sectionType;

      const heading =
        card.querySelector(".section-heading")?.value.trim() || "";

      const richText = card.querySelector(".section-richtext");

      const richContent = richText
        ? cleanContent(richText.innerHTML)
        : "";

      const verdict =
        card.querySelector(".section-verdict")?.value.trim() || "";

      const productId =
        card.querySelector(".section-product")?.value || "";

      const label =
        card.querySelector(".section-label")?.value || "";

      const productIds = [
        ...card.querySelectorAll(".section-product-check:checked")
      ].map(input => input.value);

      const articleIds = [
        ...card.querySelectorAll(".section-article-check:checked")
      ].map(input => input.value);

      // The public renderer reads comparison notes from section.content.
      const content = type === "comparison"
        ? verdict
        : richContent;

      return {
        type,
        heading,
        content,
        verdict,
        productId,
        productIds,
        articleIds,
        label
      };
    });
}

function loadSections(content) {
  $("sectionList").innerHTML = "";
  sectionCounter = 0;

  if (typeof content === "string" && content.startsWith(CONTENT_MARKER)) {
    try {
      const documentData = JSON.parse(
        content.slice(CONTENT_MARKER.length)
      );

      const sections = Array.isArray(documentData.sections)
        ? documentData.sections
        : [];

      sections.forEach(section => {
        if (sectionNames[section.type]) {
          // Older recommendation sections may have stored one productId.
          if (
            section.type === "recommendations" &&
            !Array.isArray(section.productIds) &&
            section.productId
          ) {
            section.productIds = [section.productId];
          }

          addSection(section.type, section);
        }
      });

      if (sections.length) return;
    } catch (error) {
      console.error("Could not read structured article:", error);
    }
  }

  // Legacy HTML articles remain readable and editable.
  if (content && content.trim()) {
    addSection("intro", {
      heading: "Article content",
      content
    });
  }

  showEmptySections();
}

/* --------------------------------------------------
   ARTICLE IMAGE
-------------------------------------------------- */

async function uploadCover(file) {
  if (!file) return editingImage;

  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
    throw new Error("Please choose a JPG, PNG or WebP image.");
  }

  if (file.size > 5 * 1024 * 1024) {
    throw new Error("Please choose an image smaller than 5 MB.");
  }

  const extension = file.name.split(".").pop().toLowerCase();
  const path = `${crypto.randomUUID()}.${extension}`;

  const { error } = await db.storage
    .from("article-images")
    .upload(path, file, {
      upsert: false,
      contentType: file.type
    });

  if (error) throw error;

  return path;
}

$("image").addEventListener("change", () => {
  const file = $("image").files[0];
  const preview = $("coverPreview");

  if (!file) {
    preview.innerHTML = "";
    return;
  }

  const url = URL.createObjectURL(file);

  preview.innerHTML = `
    <img src="${escapeHTML(url)}"
      alt="Selected cover image"
      style="max-width:220px;height:auto">
  `;
});

/* --------------------------------------------------
   ARTICLE CREATE AND EDIT
-------------------------------------------------- */

function resetForm() {
  $("articleForm").reset();
  $("articleId").value = "";
  $("image").value = "";
  $("coverPreview").innerHTML = "";
  $("editorHeading").textContent = "Create an article";

  editingImage = "";

  $("sectionList").innerHTML = "";
  sectionCounter = 0;

  const editorial = document.querySelector(
    'input[name="articleType"][value="editorial"]'
  );

  if (editorial) editorial.checked = true;

  message("formMessage", "");
  showEmptySections();
}

function editArticle(id) {
  const article = articles.find(item => String(item.id) === String(id));
  if (!article) return;

  resetForm();

  $("articleId").value = article.id;
  $("title").value = article.title || "";
  $("category").value = article.category || "Lifestyle";
  $("excerpt").value = article.excerpt || "";

  editingImage = article.image_path || "";

  if (editingImage) {
    $("coverPreview").innerHTML = `
      <img src="${escapeHTML(getImageUrl(editingImage))}"
        alt="Current cover image"
        style="max-width:220px;height:auto">
      <p class="editor-field-help">Current cover image</p>
    `;
  }

  loadSections(article.content || "");

  const isStructured =
    article.content?.startsWith(CONTENT_MARKER);

  if (isStructured) {
    try {
      const documentData = JSON.parse(
        article.content.slice(CONTENT_MARKER.length)
      );

      const type = documentData.articleType || "editorial";

      const radio = document.querySelector(
        `input[name="articleType"][value="${type}"]`
      );

      if (radio) radio.checked = true;
    } catch {
      // Retain the default article type.
    }
  }

  $("editorHeading").textContent = "Edit article";

  showView("editorView");

  message("formMessage", "Editing: " + article.title);

  window.scrollTo({ top: 0, behavior: "smooth" });
}

async function uniqueSlug(title, currentId) {
  const base = makeSlug(title);

  if (!base) {
    throw new Error("Please enter a title containing letters or numbers.");
  }

  let slug = base;
  let number = 2;

  while (true) {
    let query = db
      .from("articles")
      .select("id")
      .eq("slug", slug);

    if (currentId) {
      query = query.neq("id", currentId);
    }

    const { data, error } = await query.maybeSingle();

    if (error) throw error;
    if (!data) return slug;

    slug = `${base}-${number++}`;
  }
}

function buildStructuredContent() {
  const articleType = document.querySelector(
    'input[name="articleType"]:checked'
  )?.value || "editorial";

  return CONTENT_MARKER + JSON.stringify({
    version: 1,
    articleType,
    sections: readSections()
  });
}

async function saveArticle(status) {
  const title = $("title").value.trim();
  const excerpt = $("excerpt").value.trim();
  const id = $("articleId").value;

  const sections = readSections();

  if (!title || !excerpt) {
    message("formMessage", "Please complete the title and short description.");
    return;
  }

  if (!sections.length) {
    message("formMessage", "Please add at least one article section.");
    return;
  }

  const oldArticle = articles.find(
    item => String(item.id) === String(id)
  );

  $("draftButton").disabled = true;
  $("publishButton").disabled = true;

  message("formMessage", "Saving article...");

  try {
    // Existing article slugs are preserved to protect existing URLs.
    const slug = oldArticle?.slug ||
      await uniqueSlug(title, id);

    const imagePath = await uploadCover(
      $("image").files[0]
    );

    const content = buildStructuredContent();

    const row = {
      title,
      slug,
      category: $("category").value,
      excerpt,
      content,
      image_path: imagePath || null,
      status,
      published_at: status === "published"
        ? (oldArticle?.published_at || new Date().toISOString())
        : null,
      updated_at: new Date().toISOString()
    };

    const result = id
      ? await db.from("articles").update(row).eq("id", id)
      : await db.from("articles").insert(row);

    if (result.error) throw result.error;

    message(
      "formMessage",
      status === "published"
        ? "Article published successfully."
        : "Draft saved successfully."
    );

    resetForm();

    await loadArticles();
    showView("articlesView");

  } catch (error) {
    message("formMessage", "Could not save article: " + error.message);
  } finally {
    $("draftButton").disabled = false;
    $("publishButton").disabled = false;
  }
}

$("articleForm").addEventListener("submit", event => {
  event.preventDefault();
  saveArticle("draft");
});

$("publishButton").addEventListener("click", () => {
  saveArticle("published");
});

$("clearButton").addEventListener("click", () => {
  if (confirm("Clear this article form? Unsaved changes will be lost.")) {
    resetForm();
  }
});

/* --------------------------------------------------
   ARTICLE PREVIEW
-------------------------------------------------- */

$("previewButton").addEventListener("click", () => {
  const title = $("title").value.trim() || "Article preview";
  const excerpt = $("excerpt").value.trim();
  const sections = readSections();

  const sectionHtml = sections.map(section => {
    const heading = escapeHTML(
      section.heading || sectionNames[section.type] || ""
    );

    const content = section.content
      ? cleanContent(section.content)
      : "";

    const verdict = section.verdict
      ? `<p>${escapeHTML(section.verdict)}</p>`
      : "";

    return `
      <section>
        <h2>${heading}</h2>
        ${content}
        ${verdict}
      </section>
    `;
  }).join("");

  const preview = window.open("", "_blank");

  if (!preview) {
    message("formMessage", "Allow pop-ups to open the preview.");
    return;
  }

  preview.document.write(`
    <!DOCTYPE html>
    <html lang="en">
    <head>
      <meta charset="UTF-8">
      <meta name="viewport" content="width=device-width, initial-scale=1">
      <title>${escapeHTML(title)} | Preview</title>
      <link rel="stylesheet" href="${window.location.origin}/style.css">
      <style>
        body { background:#fff; color:#222; padding:30px 18px; }
        main { max-width:780px; margin:auto; }
        section { margin:40px 0; }
        h1,h2 { font-family:inherit; }
      </style>
    </head>
    <body>
      <main>
        <p>PREVIEW — NOT PUBLISHED</p>
        <h1>${escapeHTML(title)}</h1>
        <p>${escapeHTML(excerpt)}</p>
        ${sectionHtml}
      </main>
    </body>
    </html>
  `);

  preview.document.close();
});

/* --------------------------------------------------
   ARTICLE DELETE
-------------------------------------------------- */

async function deleteArticle(id) {
  const article = articles.find(item => String(item.id) === String(id));
  if (!article) return;

  if (!confirm(
    `Permanently delete "${article.title}"? This cannot be undone.`
  )) return;

  const { error } = await db
    .from("articles")
    .delete()
    .eq("id", id);

  if (error) {
    message("articleListMessage", "Could not delete article: " + error.message);
    return;
  }

  // Keep stored images; other references or backups may depend on them.
  message("articleListMessage", "Article deleted.");
  await loadArticles();
}

/* --------------------------------------------------
   INITIALISE
-------------------------------------------------- */

checkSession();
