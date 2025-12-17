/* =========================================================
   PetNourish – Full script.js
   Features:
   - Onboarding (name + role) + switch user
   - Dark mode toggle (saved)
   - Pet profile -> recommendations (sample data), save pets, delete saved pet
   - Food details + feeding calculator
   - Compare (2 items)
   - Helpers (Pet Sitting) with fake loading + profile badges
   - Map Location (Leaflet + OSM):
     - GPS locate user
     - Destination search via Nominatim
     - Route via OSRM (blue, Google-like casing)
     - Real pet shops + vet clinics via Overpass (OSM)
     - Click a place -> red route from user to that place
     - Expand map / My location controls
   ========================================================= */

(() => {
  "use strict";

  /* ---------------------------
     Utilities
  --------------------------- */

  const $ = (sel) => document.querySelector(sel);
  const $$ = (sel) => Array.from(document.querySelectorAll(sel));

  function clamp(n, min, max) {
    return Math.max(min, Math.min(max, n));
  }

  function safeText(s) {
    return String(s ?? "").replace(/[<>]/g, "");
  }

  function saveToStorage(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch (e) {}
  }

  function loadFromStorage(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) return fallback;
      return JSON.parse(raw);
    } catch (e) {
      return fallback;
    }
  }

  function showToast(message) {
    const toast = $("#toast");
    if (!toast) return;
    toast.textContent = message;
    toast.classList.add("show");
    clearTimeout(showToast._t);
    showToast._t = setTimeout(() => toast.classList.remove("show"), 2400);
  }

  function formatScore(score) {
    return `${Math.round(score)}/100`;
  }

  function kmFromMeters(m) {
    if (!Number.isFinite(m)) return "";
    if (m < 1000) return `${Math.round(m)} m`;
    return `${(m / 1000).toFixed(1)} km`;
  }

  /* ---------------------------
     User / Theme / Account UI
  --------------------------- */

  const onboardingOverlay = $("#onboarding-overlay");
  const onboardingForm = $("#onboarding-form");
  const userNameInput = $("#userName");
  const userRoleSelect = $("#userRole");

  const userGreeting = $("#user-greeting");
  const accountName = $("#account-name");
  const accountMenuName = $("#account-menu-name");
  const accountBtn = $("#account-btn");
  const accountMenu = $("#account-menu");
  const switchUserBtn = $("#switch-user-btn");

  const themeToggle = $("#theme-toggle");

  const USER_KEY = "petn_user";
  const THEME_KEY = "petn_theme";

  function getUser() {
    return loadFromStorage(USER_KEY, null);
  }

  function setUser(user) {
    saveToStorage(USER_KEY, user);
  }

  function clearUser() {
    try {
      localStorage.removeItem(USER_KEY);
    } catch (e) {}
  }

  function applyUserUI() {
    const u = getUser();
    const name = u?.name ? u.name : "Guest";

    if (accountName) accountName.textContent = name;
    if (accountMenuName) accountMenuName.textContent = name;

    if (userGreeting) {
      if (u?.name) {
        userGreeting.hidden = false;
        const roleLabel = u?.role ? ` • ${u.role.replace("-", " ")}` : "";
        userGreeting.textContent = `Hello, ${u.name}${roleLabel}`;
      } else {
        userGreeting.hidden = true;
        userGreeting.textContent = "";
      }
    }
  }

  function showOnboarding(show) {
    if (!onboardingOverlay) return;
    onboardingOverlay.style.display = show ? "flex" : "none";
    if (show) {
      // Focus on name for fast UX
      setTimeout(() => userNameInput?.focus(), 80);
    }
  }

  function setTheme(theme) {
    const isDark = theme === "dark";
    document.body.classList.toggle("theme-dark", isDark);
    saveToStorage(THEME_KEY, theme);
    // Update label/icon
    const icon = themeToggle?.querySelector(".theme-toggle__icon");
    const label = themeToggle?.querySelector(".theme-toggle__label");
    if (icon) icon.textContent = isDark ? "☀️" : "🌙";
    if (label) label.textContent = isDark ? "Light" : "Dark";
  }

  function initTheme() {
    const saved = loadFromStorage(THEME_KEY, "light");
    setTheme(saved === "dark" ? "dark" : "light");
  }

  function toggleAccountMenu(show) {
    if (!accountMenu) return;
    accountMenu.classList.toggle("show", show);
  }

  function initAccountUI() {
    applyUserUI();

    // Hide / show onboarding based on saved user
    const u = getUser();
    showOnboarding(!u?.name);

    onboardingForm?.addEventListener("submit", (e) => {
      e.preventDefault();
      const name = safeText(userNameInput?.value).trim();
      const role = safeText(userRoleSelect?.value).trim();

      if (!name) {
        showToast("Please enter your name to continue.");
        userNameInput?.focus();
        return;
      }

      setUser({ name, role });
      applyUserUI();
      showOnboarding(false);
      showToast(`Welcome, ${name}!`);
    });

    themeToggle?.addEventListener("click", () => {
      const isDark = document.body.classList.contains("theme-dark");
      setTheme(isDark ? "light" : "dark");
    });

    accountBtn?.addEventListener("click", (e) => {
      e.stopPropagation();
      const isOpen = accountMenu?.classList.contains("show");
      toggleAccountMenu(!isOpen);
    });

    switchUserBtn?.addEventListener("click", () => {
      toggleAccountMenu(false);
      clearUser();
      applyUserUI();
      showOnboarding(true);
      showToast("Logged out (concept).");
    });

    document.addEventListener("click", () => toggleAccountMenu(false));
    accountMenu?.addEventListener("click", (e) => e.stopPropagation());

    initTheme();
  }

  /* ---------------------------
     Pet Profile + Food Data
  --------------------------- */

  const petForm = $("#pet-form");
  const petNameEl = $("#petName");
  const speciesEl = $("#species");
  const ageCategoryEl = $("#ageCategory");
  const weightEl = $("#weight");
  const activityEl = $("#activity");
  const healthEl = $("#health");
  const budgetEl = $("#budget");
  const weightError = $("#weight-error");

  const resultsSubtitle = $("#results-subtitle");
  const petSummaryPill = $("#pet-summary-pill");
  const petSummaryText = $("#pet-summary-text");
  const recommendationsList = $("#recommendations-list");
  const sortByEl = $("#sortBy");

  const detailsContent = $("#details-content");
  const detailsPlaceholder = $("#details-placeholder");
  const detailName = $("#detail-name");
  const detailBrand = $("#detail-brand");
  const detailScoreText = $("#detail-score-text");
  const detailTags = $("#detail-tags");
  const detailHighlights = $("#detail-highlights");
  const detailIngredients = $("#detail-ingredients");
  const insightsList = $("#insights-list");

  const feedWeightEl = $("#feed-weight");
  const feedActivityEl = $("#feed-activity");
  const calculateBtn = $("#calculate-btn");
  const feedingOutput = $("#feeding-output");

  const comparePanel = $("#compare-panel");
  const compareGrid = $("#compare-grid");
  const clearCompareBtn = $("#clear-compare");

  const savedPetsList = $("#saved-pets-list");

  const SAVED_PETS_KEY = "petn_saved_pets";

  // Sample food database (concept only)
  const FOODS = [
    {
      id: "f1",
      name: "Balanced Bites",
      brand: "PetNourish Lab",
      emoji: "🥣",
      species: ["dog", "cat"],
      age: ["adult", "senior"],
      health: ["none", "weight"],
      protein: 28,
      price: 2,
      highlights: "Balanced nutrition with gentle fiber and stable energy.",
      ingredients: "Chicken meal, brown rice, pumpkin fiber, salmon oil, vitamins.",
      tags: ["High protein", "Daily balance", "Omega oils"]
    },
    {
      id: "f2",
      name: "Sensitive Comfort",
      brand: "GentlePaw",
      emoji: "🌿",
      species: ["dog", "cat"],
      age: ["puppy", "adult", "senior"],
      health: ["sensitive", "allergy"],
      protein: 24,
      price: 3,
      highlights: "Designed for sensitive stomach & skin (simple ingredient list).",
      ingredients: "Turkey, sweet potato, flaxseed, prebiotic fiber, minerals.",
      tags: ["Sensitive stomach", "Skin support", "Limited ingredients"]
    },
    {
      id: "f3",
      name: "Active Fuel",
      brand: "SprintKibble",
      emoji: "⚡",
      species: ["dog"],
      age: ["adult"],
      health: ["none"],
      protein: 32,
      price: 3,
      highlights: "Extra energy support for high-activity dogs.",
      ingredients: "Beef meal, oats, peas, chicken fat, joint blend.",
      tags: ["High energy", "Muscle support", "Joint blend"]
    },
    {
      id: "f4",
      name: "Kitten / Puppy Growth",
      brand: "TinyPaws",
      emoji: "🍼",
      species: ["dog", "cat"],
      age: ["puppy"],
      health: ["none", "sensitive"],
      protein: 30,
      price: 2,
      highlights: "Growth-focused nutrition for young pets.",
      ingredients: "Chicken, rice, fish oil, calcium blend, vitamins.",
      tags: ["Growth", "Brain support", "Easy digest"]
    },
    {
      id: "f5",
      name: "Senior Gentle",
      brand: "SilverWhiskers",
      emoji: "🧓",
      species: ["cat"],
      age: ["senior"],
      health: ["weight", "sensitive"],
      protein: 26,
      price: 2,
      highlights: "Gentle formula for senior cats, weight + digestion support.",
      ingredients: "White fish, barley, beet pulp, taurine, vitamins.",
      tags: ["Great with seniors", "Weight support", "Taurine"]
    },
    {
      id: "f6",
      name: "Lean & Light",
      brand: "FitFur",
      emoji: "🏃",
      species: ["dog", "cat"],
      age: ["adult", "senior"],
      health: ["weight"],
      protein: 27,
      price: 2,
      highlights: "Lower-calorie option to help maintain healthy weight.",
      ingredients: "Chicken, peas, pumpkin, L-carnitine, vitamins.",
      tags: ["Weight control", "Lower calorie", "Fiber"]
    },
    {
      id: "f7",
      name: "Allergy Guard",
      brand: "PurePlate",
      emoji: "🧬",
      species: ["dog", "cat"],
      age: ["adult", "senior"],
      health: ["allergy"],
      protein: 25,
      price: 4,
      highlights: "Allergy-friendly approach with limited common triggers.",
      ingredients: "Lamb, quinoa, coconut oil, prebiotic fiber, minerals.",
      tags: ["Allergy focus", "Simple recipe", "Skin support"]
    }
  ];

  function getCurrentProfile() {
    const petName = safeText(petNameEl?.value).trim();
    const species = safeText(speciesEl?.value);
    const age = safeText(ageCategoryEl?.value);
    const weight = Number(weightEl?.value);
    const activity = safeText(activityEl?.value);
    const health = safeText(healthEl?.value);
    const budget = safeText(budgetEl?.value);

    return { petName, species, age, weight, activity, health, budget };
  }

  function validateProfile(p) {
    let ok = true;
    if (!(p.weight > 0)) ok = false;
    if (weightError) weightError.hidden = ok;
    if (weightEl) weightEl.classList.toggle("has-error", !ok);
    return ok;
  }

  function calcMatchScore(food, profile) {
    let score = 60;

    // Species
    if (food.species.includes(profile.species)) score += 12;
    else score -= 25;

    // Age
    if (food.age.includes(profile.age)) score += 12;

    // Health focus
    if (profile.health === "none") {
      // No special needs: slightly favor balanced foods
      if (food.health.includes("none")) score += 6;
    } else {
      if (food.health.includes(profile.health)) score += 18;
      else score -= 8;
    }

    // Activity & protein
    if (profile.activity === "high") score += clamp((food.protein - 24) * 0.8, 0, 10);
    if (profile.activity === "low") score -= clamp((food.protein - 26) * 0.5, 0, 6);

    // Budget
    // price: 1 value, 2 mid, 3 premium, 4 ultra
    const budgetMap = { value: 1, mid: 2, premium: 3, any: 99 };
    const want = budgetMap[profile.budget] ?? 99;
    if (want === 99) score += 0;
    else {
      const diff = Math.abs(food.price - want);
      score += diff === 0 ? 10 : diff === 1 ? 4 : -6;
    }

    // Weight sanity: small pets vs huge meals (very loose)
    if (profile.weight < 3 && food.protein > 30) score -= 2;
    if (profile.weight > 18 && food.protein >= 28) score += 2;

    return clamp(score, 0, 100);
  }

  function buildBadgesForProfile(profile) {
    const badges = [];
    if (profile.species === "cat") badges.push("Best for cats");
    if (profile.species === "dog") badges.push("Best for dogs");
    if (profile.age === "senior") badges.push("Great with seniors");
    if (profile.health === "sensitive") badges.push("Gentle digestion");
    if (profile.health === "allergy") badges.push("Allergy-aware");
    if (profile.health === "weight") badges.push("Weight support");
    return badges.slice(0, 2);
  }

  function buildInsights(food, profile, score) {
    const insights = [];

    insights.push(`Match score is ${Math.round(score)}/100 based on species, age and health focus.`);

    if (food.health.includes(profile.health) && profile.health !== "none") {
      insights.push(`This option aligns with your health focus: ${profile.health.replace("-", " ")}.`);
    } else if (profile.health !== "none") {
      insights.push(`This is a general option; consider switching if symptoms continue.`);
    }

    if (profile.activity === "high" && food.protein >= 28) insights.push("Higher protein can support active routines.");
    if (profile.activity === "low" && food.tags.some(t => /weight|fiber/i.test(t))) insights.push("Fiber/weight-focused foods can help low-activity pets.");

    if (profile.age === "puppy") insights.push("Young pets benefit from growth-friendly nutrition and DHA/omega oils.");
    if (profile.age === "senior") insights.push("Senior pets often do better with easier digestion and joint/weight support.");

    return insights.slice(0, 5);
  }

  function renderRecommendationCard(item) {
    const { food, score, profileBadges } = item;

    const chips = [
      ...profileBadges.map(b => `<span class="chip chip-green">${safeText(b)}</span>`),
      ...food.tags.slice(0, 2).map(t => `<span class="chip">${safeText(t)}</span>`)
    ].slice(0, 4).join("");

    return `
      <div class="rec-card" data-food-id="${food.id}">
        <div class="rec-avatar">${safeText(food.emoji)}</div>

        <div class="rec-content">
          <p class="rec-title">${safeText(food.name)}</p>
          <div class="rec-brand-line">
            <span class="rec-brand">${safeText(food.brand)}</span>
            <span class="score-bubble">${formatScore(score)}</span>
          </div>

          <div class="chip-row">${chips}</div>

          <div class="match-meter" aria-label="Match meter">
            <div class="match-meter-fill" style="width:${score}%;"></div>
          </div>
        </div>

        <div class="rec-actions">
          <button class="favorite-toggle" data-fav-id="${food.id}" type="button" aria-label="Toggle favourite">
            🤍
          </button>

          <label class="compare-control" title="Compare">
            <input class="compare-checkbox" type="checkbox" data-compare-id="${food.id}">
            Compare
          </label>
        </div>
      </div>
    `;
  }

  // Compare state: max 2
  let compareSet = new Set();

  function renderComparePanel(sortedItems) {
    if (!comparePanel || !compareGrid) return;

    const ids = Array.from(compareSet);
    if (ids.length < 2) {
      comparePanel.hidden = true;
      compareGrid.innerHTML = "";
      return;
    }

    const a = sortedItems.find(x => x.food.id === ids[0]);
    const b = sortedItems.find(x => x.food.id === ids[1]);
    if (!a || !b) {
      comparePanel.hidden = true;
      return;
    }

    comparePanel.hidden = false;

    const rows = [
      { label: "Name", a: a.food.name, b: b.food.name },
      { label: "Brand", a: a.food.brand, b: b.food.brand },
      { label: "Protein", a: `${a.food.protein}%`, b: `${b.food.protein}%` },
      { label: "Health focus", a: a.food.health.join(", "), b: b.food.health.join(", ") },
      { label: "Price tier", a: priceTierLabel(a.food.price), b: priceTierLabel(b.food.price) },
      { label: "Match score", a: `${Math.round(a.score)}/100`, b: `${Math.round(b.score)}/100` }
    ];

    compareGrid.innerHTML = rows.map(r => `
      <div class="compare-label">${safeText(r.label)}</div>
      <div class="compare-pill"><span class="compare-cell-title">${safeText(r.a)}</span></div>
      <div class="compare-pill"><span class="compare-cell-title">${safeText(r.b)}</span></div>
    `).join("");
  }

  function priceTierLabel(tier) {
    if (tier === 1) return "Value";
    if (tier === 2) return "Mid";
    if (tier === 3) return "Premium";
    return "Ultra";
  }

  // Favourites (concept): per user
  function favKey() {
    const u = getUser();
    const name = (u?.name || "guest").toLowerCase().replace(/\s+/g, "_");
    return `petn_favs_${name}`;
  }

  function loadFavs() {
    const arr = loadFromStorage(favKey(), []);
    return new Set(Array.isArray(arr) ? arr : []);
  }

  function saveFavs(set) {
    saveToStorage(favKey(), Array.from(set));
  }

  let favsSet = new Set();

  function applyFavUI(container) {
    if (!container) return;
    container.querySelectorAll(".favorite-toggle").forEach(btn => {
      const id = btn.getAttribute("data-fav-id");
      const isFav = favsSet.has(id);
      btn.classList.toggle("favorite-toggle--active", isFav);
      btn.textContent = isFav ? "❤️" : "🤍";
    });
  }

  function renderRecommendations(profile) {
    if (!recommendationsList) return;

    favsSet = loadFavs();

    const items = FOODS
      .map(food => ({
        food,
        score: calcMatchScore(food, profile),
        profileBadges: buildBadgesForProfile(profile)
      }))
      .filter(x => x.score > 15);

    const sortBy = sortByEl?.value || "match";
    if (sortBy === "match") items.sort((a, b) => b.score - a.score);
    if (sortBy === "price") items.sort((a, b) => a.food.price - b.food.price);
    if (sortBy === "protein") items.sort((a, b) => b.food.protein - a.food.protein);

    recommendationsList.innerHTML = items.map(renderRecommendationCard).join("");

    // Subtitle + pill
    if (resultsSubtitle) {
      const n = items.length;
      resultsSubtitle.textContent = n ? `Showing ${n} options for your pet.` : "No matches found. Try changing health focus or budget.";
    }

    if (petSummaryPill && petSummaryText) {
      petSummaryPill.hidden = false;
      const name = profile.petName ? profile.petName : "Your pet";
      petSummaryText.textContent = `${name} • ${profile.species} • ${profile.age}`;
    }

    // Animate meter fills
    requestAnimationFrame(() => {
      $$(".match-meter-fill").forEach(m => {
        // already set in style attr; forced reflow not required
      });
    });

    // Selection & interactions
    recommendationsList.querySelectorAll(".rec-card").forEach(card => {
      card.addEventListener("click", (e) => {
        // Don’t trigger selection when clicking buttons/checkboxes
        const t = e.target;
        if (t.closest(".favorite-toggle") || t.closest(".compare-control")) return;
        const id = card.getAttribute("data-food-id");
        const item = items.find(x => x.food.id === id);
        if (!item) return;
        setActiveRecCard(id);
        renderDetails(item, profile);
      });
    });

    recommendationsList.querySelectorAll(".favorite-toggle").forEach(btn => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const id = btn.getAttribute("data-fav-id");
        if (!id) return;
        if (favsSet.has(id)) favsSet.delete(id);
        else favsSet.add(id);
        saveFavs(favsSet);
        applyFavUI(recommendationsList);
        showToast(favsSet.has(id) ? "Added to favourites (concept)." : "Removed from favourites.");
      });
    });

    recommendationsList.querySelectorAll(".compare-checkbox").forEach(chk => {
      chk.addEventListener("click", (e) => e.stopPropagation());
      chk.addEventListener("change", () => {
        const id = chk.getAttribute("data-compare-id");
        if (!id) return;

        if (chk.checked) {
          if (compareSet.size >= 2) {
            chk.checked = false;
            showToast("Comparison supports 2 items.");
            return;
          }
          compareSet.add(id);
        } else {
          compareSet.delete(id);
        }

        renderComparePanel(items);
      });
    });

    clearCompareBtn?.addEventListener("click", () => {
      compareSet.clear();
      recommendationsList.querySelectorAll(".compare-checkbox").forEach(chk => chk.checked = false);
      renderComparePanel(items);
      showToast("Comparison cleared.");
    });

    // Apply fav UI & reset compare states
    applyFavUI(recommendationsList);

    // Keep compare checkbox UI consistent
    recommendationsList.querySelectorAll(".compare-checkbox").forEach(chk => {
      const id = chk.getAttribute("data-compare-id");
      chk.checked = compareSet.has(id);
    });

    renderComparePanel(items);
  }

  function setActiveRecCard(foodId) {
    $$(".rec-card").forEach(c => c.classList.toggle("rec-card--active", c.getAttribute("data-food-id") === foodId));
  }

  function renderDetails(item, profile) {
    if (!detailsContent || !detailsPlaceholder) return;

    detailsPlaceholder.hidden = true;
    detailsContent.hidden = false;
    detailsContent.classList.remove("details-animate");
    void detailsContent.offsetWidth; // retrigger
    detailsContent.classList.add("details-animate");

    const { food, score } = item;

    if (detailName) detailName.textContent = food.name;
    if (detailBrand) detailBrand.textContent = food.brand;
    if (detailScoreText) detailScoreText.textContent = `Match ${formatScore(score)}`;

    if (detailTags) {
      const badges = buildBadgesForProfile(profile);
      const tags = [...badges, ...food.tags].slice(0, 6);
      detailTags.innerHTML = tags.map((t, i) => {
        const cls = i < badges.length ? "chip chip-green" : "chip";
        return `<span class="${cls}">${safeText(t)}</span>`;
      }).join("");
    }

    if (detailHighlights) detailHighlights.textContent = food.highlights;
    if (detailIngredients) detailIngredients.textContent = food.ingredients;

    if (insightsList) {
      const insights = buildInsights(food, profile, score);
      insightsList.innerHTML = insights.map(x => `<li>${safeText(x)}</li>`).join("");
    }

    // Feeding calculator defaults
    if (feedWeightEl) feedWeightEl.value = String(profile.weight || "");
    if (feedActivityEl) feedActivityEl.value = profile.activity || "normal";
    updateFeedingEstimate(profile.species, Number(feedWeightEl?.value || profile.weight), feedActivityEl?.value);

    // Scroll into view nicely on mobile
    const detailsCard = $("#details-card");
    if (detailsCard && window.innerWidth < 960) {
      detailsCard.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }

  function updateFeedingEstimate(species, weightKg, activity) {
    if (!feedingOutput) return;

    const w = Number(weightKg);
    if (!(w > 0)) {
      feedingOutput.textContent = "Daily amount: – g (estimate)";
      return;
    }

    // Very simple concept formula (not veterinary advice).
    // Base grams/kg/day adjusted by activity and species.
    let base = species === "cat" ? 16 : 18; // grams per kg/day baseline
    if (activity === "low") base *= 0.9;
    if (activity === "high") base *= 1.15;

    const grams = Math.round(w * base);
    feedingOutput.textContent = `Daily amount: ${grams} g (estimate)`;
  }

  function initFeedingCalc() {
    calculateBtn?.addEventListener("click", () => {
      const profile = getCurrentProfile();
      const w = Number(feedWeightEl?.value || profile.weight);
      const act = feedActivityEl?.value || profile.activity || "normal";
      updateFeedingEstimate(profile.species, w, act);
      showToast("Feeding estimate updated (concept).");
    });
  }

  /* ---------------------------
     Saved Pets
  --------------------------- */

  function loadSavedPets() {
    const arr = loadFromStorage(SAVED_PETS_KEY, []);
    return Array.isArray(arr) ? arr : [];
  }

  function saveSavedPets(arr) {
    saveToStorage(SAVED_PETS_KEY, arr);
  }

  function upsertSavedPet(profile) {
    const list = loadSavedPets();
    const key = (profile.petName || "").trim().toLowerCase();
    if (!key) return;

    const idx = list.findIndex(p => (p.petName || "").trim().toLowerCase() === key);
    const payload = {
      petName: profile.petName,
      species: profile.species,
      age: profile.age,
      weight: profile.weight,
      activity: profile.activity,
      health: profile.health,
      budget: profile.budget,
      savedAt: Date.now()
    };

    if (idx >= 0) list[idx] = payload;
    else list.unshift(payload);

    // Limit saved pets
    saveSavedPets(list.slice(0, 12));
  }

  function deleteSavedPetByName(name) {
    const list = loadSavedPets();
    const key = (name || "").trim().toLowerCase();
    const next = list.filter(p => (p.petName || "").trim().toLowerCase() !== key);
    saveSavedPets(next);
  }

  function fillProfileForm(p) {
    if (petNameEl) petNameEl.value = p.petName || "";
    if (speciesEl) speciesEl.value = p.species || "dog";
    if (ageCategoryEl) ageCategoryEl.value = p.age || "adult";
    if (weightEl) weightEl.value = p.weight ? String(p.weight) : "";
    if (activityEl) activityEl.value = p.activity || "normal";
    if (healthEl) healthEl.value = p.health || "none";
    if (budgetEl) budgetEl.value = p.budget || "mid";
  }

  function renderSavedPets() {
    if (!savedPetsList) return;
    const list = loadSavedPets();

    if (!list.length) {
      savedPetsList.innerHTML = `<span class="helper-text">No saved pets yet. Submit a profile to save.</span>`;
      return;
    }

    savedPetsList.innerHTML = list.map(p => `
      <div class="saved-pet-chip" data-pet="${safeText(p.petName)}" title="Load ${safeText(p.petName)}">
        <span class="saved-pet-main">${safeText(p.petName)}</span>
        <button class="saved-pet-delete" type="button" data-del="${safeText(p.petName)}" aria-label="Delete saved pet">×</button>
      </div>
    `).join("");

    savedPetsList.querySelectorAll(".saved-pet-chip").forEach(chip => {
      chip.addEventListener("click", (e) => {
        const delBtn = e.target.closest(".saved-pet-delete");
        if (delBtn) return;

        const name = chip.getAttribute("data-pet");
        const list = loadSavedPets();
        const p = list.find(x => x.petName === name);
        if (!p) return;

        fillProfileForm(p);
        showToast(`Loaded ${name}.`);
        // Trigger new recommendations
        const profile = getCurrentProfile();
        if (validateProfile(profile)) renderRecommendations(profile);
      });
    });

    savedPetsList.querySelectorAll(".saved-pet-delete").forEach(btn => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const name = btn.getAttribute("data-del");
        if (!name) return;
        deleteSavedPetByName(name);
        renderSavedPets();
        showToast(`Deleted ${name}.`);
      });
    });
  }

  /* ---------------------------
     Helpers: Pet Sitting (fake loading)
  --------------------------- */

  const sittersType = $("#sitters-type");
  const sittersLocation = $("#sitters-location");
  const sittersSearchBtn = $("#sitters-search-btn");
  const sittersList = $("#sitters-list");

  const SITTERS = [
    { name: "Linh Tran", avatar: "🧑‍🍼", rating: 4.9, note: "Calm, careful — great for shy pets.", tags: ["Great with seniors", "Home visits"] },
    { name: "Minh Nguyen", avatar: "🐕", rating: 4.8, note: "Active routines, long walks, photo updates.", tags: ["Best for dogs", "Boarding"] },
    { name: "Thao Le", avatar: "🐈", rating: 4.7, note: "Cat-friendly space, quiet home environment.", tags: ["Best for cats", "Medication help"] },
    { name: "Khoa Pham", avatar: "🏡", rating: 4.8, note: "Flexible schedule, early morning check-ins.", tags: ["Home visits", "Great with seniors"] },
    { name: "Vy Vo", avatar: "✨", rating: 4.6, note: "Patient caregiver, good for anxious pets.", tags: ["Calm handling", "Best for cats"] }
  ];

  function sitterMatchBadges(profile) {
    const out = [];
    if (profile.species === "cat") out.push("Best for cats");
    if (profile.species === "dog") out.push("Best for dogs");
    if (profile.age === "senior") out.push("Great with seniors");
    return out.slice(0, 2);
  }

  function renderSittersSkeleton() {
    if (!sittersList) return;
    sittersList.innerHTML = Array.from({ length: 3 }).map(() => `
      <div class="sitter-card">
        <div class="skeleton-avatar"></div>
        <div class="skeleton-content">
          <div class="skeleton-line long"></div>
          <div class="skeleton-line medium"></div>
          <div class="skeleton-line short"></div>
        </div>
      </div>
    `).join("");
  }

  function renderSitters(profile) {
    if (!sittersList) return;

    const type = sittersType?.value || "any";
    const loc = safeText(sittersLocation?.value).trim();

    const matches = sitterMatchBadges(profile);
    const filtered = SITTERS.filter(s => {
      if (type === "boarding") return s.tags.some(t => /Boarding/i.test(t));
      if (type === "home-visit") return s.tags.some(t => /Home visits/i.test(t));
      return true;
    });

    sittersList.innerHTML = filtered.map(s => {
      const tags = [...matches, ...s.tags].slice(0, 4);
      return `
        <div class="sitter-card">
          <div class="sitter-avatar">${safeText(s.avatar)}</div>
          <div class="sitter-main">
            <div class="sitter-header-row">
              <p class="sitter-name">${safeText(s.name)}</p>
              <span class="sitter-rating">⭐ ${safeText(s.rating)}</span>
            </div>
            <p class="sitter-meta">${loc ? `Near ${safeText(loc)} • ` : ""}${type === "any" ? "Mixed services" : safeText(type.replace("-", " "))}</p>
            <div class="sitter-tags">
              ${tags.map(t => `
                <span class="sitter-tag ${matches.includes(t) ? "sitter-tag--match" : ""}">${safeText(t)}</span>
              `).join("")}
            </div>
            <p class="sitter-note">${safeText(s.note)}</p>
          </div>
        </div>
      `;
    }).join("");
  }

  function initSitters() {
    sittersSearchBtn?.addEventListener("click", async () => {
      const profile = getCurrentProfile();
      if (!validateProfile(profile)) {
        showToast("Please enter a valid pet weight first.");
        return;
      }

      sittersSearchBtn.classList.add("is-loading");
      renderSittersSkeleton();

      // Fake loading
      await new Promise(r => setTimeout(r, 1100));

      sittersSearchBtn.classList.remove("is-loading");
      renderSitters(profile);
      showToast("Found helpers (concept).");
    });
  }

  /* ---------------------------
     Map (Leaflet + OSM + OSRM + Overpass)
  --------------------------- */

  const shopsSearchBtn = $("#shops-search-btn");
  const destinationInput = $("#shop-location");
  const shopsMapEl = $("#shops-map");
  const shopsListEl = $("#shops-list");

  const mapExpandBtn = $("#map-expand-btn");
  const mapMyLocationBtn = $("#map-my-location-btn");

  let osmMap = null;
  let userCoords = null; // [lat, lon]
  let userMarker = null;
  let destMarker = null;

  let blueRouteLayer = null;
  let redRouteLayer = null;
  let placesLayer = null;

  let lastRouteGeoJSON = null; // for "along the route" searching
  let currentPlaces = [];

  const DEFAULT_HCM = [10.776, 106.700]; // D1-ish
  const OSM_TILE = "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png";

  function ensureMap() {
    if (!shopsMapEl) return null;

    if (osmMap) return osmMap;

    osmMap = L.map("shops-map", {
      zoomControl: true,
      preferCanvas: true
    }).setView(DEFAULT_HCM, 13);

    L.tileLayer(OSM_TILE, {
      maxZoom: 19,
      attribution: '&copy; OpenStreetMap contributors'
    }).addTo(osmMap);

    blueRouteLayer = L.layerGroup().addTo(osmMap);
    redRouteLayer = L.layerGroup().addTo(osmMap);
    placesLayer = L.layerGroup().addTo(osmMap);

    return osmMap;
  }

  function setMapExpanded(expanded) {
    if (!shopsMapEl || !osmMap) return;
    shopsMapEl.classList.toggle("map-expanded", expanded);
    document.body.classList.toggle("map-expanded-lock", expanded);
    if (mapExpandBtn) mapExpandBtn.textContent = expanded ? "Exit full map" : "Expand map";

    setTimeout(() => osmMap.invalidateSize(true), 250);
  }

  function clearRoutesAndPlaces() {
    blueRouteLayer?.clearLayers();
    redRouteLayer?.clearLayers();
    placesLayer?.clearLayers();
    if (shopsListEl) shopsListEl.innerHTML = "";
    lastRouteGeoJSON = null;
    currentPlaces = [];
  }

  async function getUserGPS() {
    return new Promise((resolve, reject) => {
      if (!navigator.geolocation) return reject(new Error("Geolocation not supported"));
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          resolve([pos.coords.latitude, pos.coords.longitude]);
        },
        (err) => reject(err),
        { enableHighAccuracy: true, timeout: 12000, maximumAge: 15000 }
      );
    });
  }

  function renderUserMarker(latlng) {
    if (!osmMap) return;
    userCoords = [latlng[0], latlng[1]];

    if (userMarker) {
      userMarker.setLatLng(userCoords);
    } else {
      userMarker = L.marker(userCoords, { title: "You" }).addTo(osmMap);
      userMarker.bindPopup("📍 You are here");
    }
  }

  function renderDestMarker(latlng, label) {
    if (!osmMap) return;

    if (destMarker) {
      destMarker.setLatLng(latlng);
    } else {
      destMarker = L.marker(latlng, { title: "Destination" }).addTo(osmMap);
    }
    destMarker.bindPopup(`🎯 Destination<br>${safeText(label || "")}`).openPopup();
  }

  // Nominatim search
  async function geocodeDestination(query) {
    const q = query.trim();
    if (!q) throw new Error("Empty destination");

    // Bias viewbox around HCM for better results (not strict, but helps)
    const viewbox = "106.35,10.50,106.95,11.10"; // left,top,right,bottom
    const url =
      `https://nominatim.openstreetmap.org/search?` +
      `format=json&limit=1&addressdetails=1&accept-language=en&` +
      `q=${encodeURIComponent(q)}&viewbox=${viewbox}&bounded=0`;

    const res = await fetch(url, { headers: { "Accept": "application/json" } });
    if (!res.ok) throw new Error("Geocoding failed");
    const data = await res.json();
    if (!Array.isArray(data) || !data.length) throw new Error("No results found");

    const r = data[0];
    return {
      lat: Number(r.lat),
      lon: Number(r.lon),
      label: r.display_name || q
    };
  }

  // OSRM route
  async function fetchRouteOSRM(fromLatLng, toLatLng) {
    const [fLat, fLon] = fromLatLng;
    const [tLat, tLon] = toLatLng;

    const url =
      `https://router.project-osrm.org/route/v1/driving/` +
      `${fLon},${fLat};${tLon},${tLat}` +
      `?overview=full&geometries=geojson&steps=false`;

    const res = await fetch(url);
    if (!res.ok) throw new Error("Routing failed");
    const data = await res.json();
    const route = data?.routes?.[0];
    if (!route?.geometry?.coordinates?.length) throw new Error("No route geometry");

    // geojson coords are [lon,lat]
    const coords = route.geometry.coordinates.map(([lon, lat]) => [lat, lon]);
    return {
      coords,
      distance: route.distance,
      duration: route.duration,
      geojson: route.geometry
    };
  }

  function drawBlueRoute(coords) {
    if (!blueRouteLayer) return;
    blueRouteLayer.clearLayers();

    // Google-like route: white casing + blue line
    L.polyline(coords, { color: "white", weight: 8, opacity: 0.9 }).addTo(blueRouteLayer);
    L.polyline(coords, { color: "#1A73E8", weight: 4, opacity: 0.95 }).addTo(blueRouteLayer);
  }

  function drawRedRoute(coords) {
    if (!redRouteLayer) return;
    redRouteLayer.clearLayers();

    L.polyline(coords, { color: "white", weight: 8, opacity: 0.9 }).addTo(redRouteLayer);
    L.polyline(coords, { color: "#EA4335", weight: 4, opacity: 0.95 }).addTo(redRouteLayer);
  }

  function fitToCoords(coords) {
    if (!osmMap || !coords?.length) return;
    const bounds = L.latLngBounds(coords.map(c => L.latLng(c[0], c[1])));
    osmMap.fitBounds(bounds.pad(0.18));
  }

  // Overpass: fetch pet shops + vets in bbox around route
  function bboxFromCoords(coords, padDeg = 0.02) {
    // coords: [lat,lon]
    let minLat = 90, maxLat = -90, minLon = 180, maxLon = -180;
    coords.forEach(([lat, lon]) => {
      minLat = Math.min(minLat, lat);
      maxLat = Math.max(maxLat, lat);
      minLon = Math.min(minLon, lon);
      maxLon = Math.max(maxLon, lon);
    });
    return {
      south: minLat - padDeg,
      west: minLon - padDeg,
      north: maxLat + padDeg,
      east: maxLon + padDeg
    };
  }

  async function fetchPetPlacesAlongRoute(routeCoords) {
    const bbox = bboxFromCoords(routeCoords, 0.02);

    // shop=pet, amenity=veterinary, shop=pet_grooming, amenity=animal_boarding (if exists)
    const query = `
      [out:json][timeout:25];
      (
        node["shop"="pet"](${bbox.south},${bbox.west},${bbox.north},${bbox.east});
        way["shop"="pet"](${bbox.south},${bbox.west},${bbox.north},${bbox.east});
        relation["shop"="pet"](${bbox.south},${bbox.west},${bbox.north},${bbox.east});

        node["amenity"="veterinary"](${bbox.south},${bbox.west},${bbox.north},${bbox.east});
        way["amenity"="veterinary"](${bbox.south},${bbox.west},${bbox.north},${bbox.east});
        relation["amenity"="veterinary"](${bbox.south},${bbox.west},${bbox.north},${bbox.east});

        node["shop"="pet_grooming"](${bbox.south},${bbox.west},${bbox.north},${bbox.east});
        way["shop"="pet_grooming"](${bbox.south},${bbox.west},${bbox.north},${bbox.east});
        relation["shop"="pet_grooming"](${bbox.south},${bbox.west},${bbox.north},${bbox.east});
      );
      out center tags 80;
    `.trim();

    const url = "https://overpass-api.de/api/interpreter";
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8" },
      body: `data=${encodeURIComponent(query)}`
    });
    if (!res.ok) throw new Error("Overpass failed");
    const data = await res.json();

    const els = Array.isArray(data?.elements) ? data.elements : [];
    const places = els.map(el => {
      const tags = el.tags || {};
      const name = tags.name || tags["name:en"] || "Unnamed place";
      const kind =
        tags.amenity === "veterinary" ? "Vet clinic" :
        tags.shop === "pet" ? "Pet shop" :
        tags.shop === "pet_grooming" ? "Grooming" :
        "Pet place";

      // Node has lat/lon; ways/relations use center
      const lat = el.lat ?? el.center?.lat;
      const lon = el.lon ?? el.center?.lon;
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;

      const addr =
        [tags["addr:housenumber"], tags["addr:street"], tags["addr:suburb"], tags["addr:city"]]
          .filter(Boolean).join(" ").trim();

      return {
        id: `${el.type}/${el.id}`,
        name,
        kind,
        lat,
        lon,
        address: addr,
        phone: tags.phone || tags["contact:phone"] || "",
        website: tags.website || tags["contact:website"] || "",
        opening: tags.opening_hours || ""
      };
    }).filter(Boolean);

    // Deduplicate by rounded coords + name
    const seen = new Set();
    const deduped = [];
    for (const p of places) {
      const key = `${p.name}|${p.kind}|${p.lat.toFixed(5)}|${p.lon.toFixed(5)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      deduped.push(p);
    }

    // Limit for UI
    return deduped.slice(0, 40);
  }

  function markerEmojiForKind(kind) {
    if (/vet/i.test(kind)) return "🏥";
    if (/groom/i.test(kind)) return "✂️";
    return "🛒";
  }

  function renderPlacesOnMap(places) {
    if (!placesLayer || !osmMap) return;
    placesLayer.clearLayers();

    places.forEach(p => {
      const m = L.marker([p.lat, p.lon], { title: p.name });
      m.addTo(placesLayer);

      const label = `
        <strong>${safeText(p.name)}</strong><br>
        ${safeText(p.kind)}<br>
        ${p.address ? safeText(p.address) + "<br>" : ""}
        <em>Tap to route here</em>
      `;
      m.bindPopup(label);

      m.on("click", () => {
        routeToPlace(p);
      });
    });
  }

  function renderPlacesList(places) {
    if (!shopsListEl) return;
    if (!places.length) {
      shopsListEl.innerHTML = `<div class="helper-text">No pet places found in this area (try zooming out or another destination).</div>`;
      return;
    }

    shopsListEl.innerHTML = places.map(p => `
      <div class="shop-card" data-place="${safeText(p.id)}">
        <div class="shop-emoji">${markerEmojiForKind(p.kind)}</div>
        <div class="shop-main">
          <div class="shop-header-row">
            <p class="shop-name">${safeText(p.name)}</p>
            <span class="shop-meta">${safeText(p.kind)}</span>
          </div>
          <div class="shop-badges">
            ${p.address ? `<span class="shop-badge">${safeText(p.address)}</span>` : `<span class="shop-badge">Address not listed</span>`}
            ${p.opening ? `<span class="shop-badge">${safeText(p.opening)}</span>` : ``}
          </div>
        </div>
      </div>
    `).join("");

    shopsListEl.querySelectorAll(".shop-card").forEach(card => {
      card.addEventListener("click", () => {
        const id = card.getAttribute("data-place");
        const p = places.find(x => x.id === id);
        if (!p) return;
        osmMap?.setView([p.lat, p.lon], 17, { animate: true });
        routeToPlace(p);
      });
    });
  }

  async function routeToPlace(place) {
    if (!userCoords) {
      showToast("Allow GPS first to route to a place.");
      return;
    }

    try {
      const to = [place.lat, place.lon];
      const r = await fetchRouteOSRM(userCoords, to);
      drawRedRoute(r.coords);
      showToast(`Routing to: ${place.name}`);
    } catch (e) {
      showToast("Could not create route to this place (routing service busy).");
    }
  }

  async function initRouteMap() {
    ensureMap();

    // Try GPS (don’t block UI if user denies)
    if (!userCoords) {
      try {
        const gps = await getUserGPS();
        renderUserMarker(gps);
        osmMap.setView(gps, 15, { animate: true });
      } catch (e) {
        // Keep default HCM view
        showToast("GPS not available. You can still search a destination.");
      }
    }
  }

  async function runMapSearch() {
    ensureMap();
    clearRoutesAndPlaces();

    // Ensure we have user location for the “Google-map feel”
    await initRouteMap();

    const q = safeText(destinationInput?.value).trim();
    if (!q) {
      showToast("Type a destination first.");
      destinationInput?.focus();
      return;
    }

    if (!userCoords) {
      showToast("Please allow GPS to route from your location.");
      return;
    }

    shopsSearchBtn?.classList.add("is-loading");

    try {
      // 1) Geocode destination (OSM)
      const dest = await geocodeDestination(q);
      const destLatLng = [dest.lat, dest.lon];
      renderDestMarker(destLatLng, dest.label);

      // 2) Route from user to destination (OSRM)
      const route = await fetchRouteOSRM(userCoords, destLatLng);
      lastRouteGeoJSON = route.geojson;

      drawBlueRoute(route.coords);
      fitToCoords(route.coords);

      showToast(`Route: ${kmFromMeters(route.distance)} (concept)`);

      // 3) Fetch real pet places around the route bbox (Overpass)
      const places = await fetchPetPlacesAlongRoute(route.coords);
      currentPlaces = places;

      renderPlacesOnMap(places);
      renderPlacesList(places);

      // Slight zoom out like real maps once everything loads
      setTimeout(() => {
        if (osmMap && route.coords?.length) fitToCoords(route.coords);
      }, 200);

    } catch (e) {
      showToast(e?.message || "Map search failed.");
    } finally {
      shopsSearchBtn?.classList.remove("is-loading");
    }
  }

  function initMapUI() {
    shopsSearchBtn?.addEventListener("click", () => runMapSearch());

    destinationInput?.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        runMapSearch();
      }
    });

    mapExpandBtn?.addEventListener("click", () => {
      const expanded = shopsMapEl?.classList.contains("map-expanded");
      setMapExpanded(!expanded);
    });

    mapMyLocationBtn?.addEventListener("click", async () => {
      await initRouteMap();
      if (osmMap && userCoords) {
        osmMap.setView(userCoords, 16, { animate: true });
        userMarker?.openPopup();
      }
    });

    // Close fullscreen with ESC
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && shopsMapEl?.classList.contains("map-expanded")) {
        setMapExpanded(false);
      }
    });
  }

  /* ---------------------------
     Main init
  --------------------------- */

  function initPetFlow() {
    renderSavedPets();
    initFeedingCalc();

    sortByEl?.addEventListener("change", () => {
      const profile = getCurrentProfile();
      if (validateProfile(profile)) renderRecommendations(profile);
    });

    petForm?.addEventListener("submit", (e) => {
      e.preventDefault();

      const profile = getCurrentProfile();
      if (!validateProfile(profile)) {
        showToast("Please enter a valid weight.");
        return;
      }

      // Save pet if named
      if (profile.petName) {
        upsertSavedPet(profile);
        renderSavedPets();
      }

      // Reset compare
      compareSet.clear();
      renderRecommendations(profile);

      showToast("Recommendations updated.");
    });
  }

  document.addEventListener("DOMContentLoaded", () => {
    initAccountUI();
    initPetFlow();
    initSitters();
    initMapUI();

    // Initialize map quietly so the tile shows even before searching
    ensureMap();
    initRouteMap();
  });

})();
