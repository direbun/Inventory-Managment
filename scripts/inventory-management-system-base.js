const MODULE_ID = "inventory-managment-system-base";

const SETTINGS = {
  INVENTORY: "inventoryState",
  CATALOG: "lootCatalog",
  LOCK_KEY: "lockKey",
  OPEN_KEY: "openKey"
};

const DEFAULT_ICON = "icons/svg/item-bag.svg";
const DEFAULT_CATEGORY = "Uncategorized";
const DEFAULT_INVENTORY = {
  id: "main",
  name: "Main Inventory",
  rows: 6,
  columns: 10,
  backgroundImage: "",
  cells: [],
  items: []
};
const DEFAULT_INVENTORY_STATE = { inventories: [DEFAULT_INVENTORY] };
const DEFAULT_CATALOG = { items: [] };
const DEFAULT_LOCK_KEY = "Control";
const DEFAULT_OPEN_KEY = "Shift+I";
const MIN_GRID_SIZE = 1;
const MAX_GRID_SIZE = 20;
const MAX_ITEM_SIZE = 10;
const INVENTORY_CELL_SIZE = 56;
const SHAPE_EDITOR_CELL_SIZE = 32;
const INVENTORY_SHAPE_EDITOR_CELL_SIZE = 44;

const { ApplicationV2 } = foundry.applications.api;

let groupInventoryApp;
let prepApp;

Hooks.once("init", () => {
  registerSettings();
});

Hooks.once("ready", () => {
  game.socket.on(`module.${MODULE_ID}`, handleSocketMessage);
  window.addEventListener("keydown", handleInventoryShortcut);

  game.modules.get(MODULE_ID).api = {
    openInventory,
    openPrep,
    getInventory,
    getInventories,
    getCatalog
  };
});

Hooks.on("updateSetting", (setting) => {
  if (!setting?.key?.startsWith(`${MODULE_ID}.`)) return;
  if (![SETTINGS.INVENTORY, SETTINGS.CATALOG].some((key) => setting.key.endsWith(key))) return;
  renderOpenApps();
});

function registerSettings() {
  game.settings.register(MODULE_ID, SETTINGS.INVENTORY, {
    name: "Group Inventory State",
    scope: "world",
    config: false,
    type: Object,
    default: DEFAULT_INVENTORY_STATE
  });

  game.settings.register(MODULE_ID, SETTINGS.CATALOG, {
    name: "Loot Catalog",
    scope: "world",
    config: false,
    type: Object,
    default: DEFAULT_CATALOG
  });

  game.settings.register(MODULE_ID, SETTINGS.LOCK_KEY, {
    name: "Lock Item Hover Key",
    hint: "GM-only key used while hovering a group inventory item to lock or unlock it. Examples: Control, Alt, Shift, l.",
    scope: "client",
    config: true,
    type: String,
    default: DEFAULT_LOCK_KEY
  });

  game.settings.register(MODULE_ID, SETTINGS.OPEN_KEY, {
    name: "Open Inventory Shortcut",
    hint: "Client-side shortcut used to open or close the group inventory. Examples: Shift+I, Control+I, Alt+B.",
    scope: "client",
    config: true,
    type: String,
    default: DEFAULT_OPEN_KEY
  });

  game.settings.registerMenu(MODULE_ID, "lootPrep", {
    name: "Group Inventory Prep",
    label: "Open Prep",
    hint: "Configure the shared inventory tabs and prepare loot items for the group.",
    icon: "fa-solid fa-boxes-stacked",
    type: GroupInventoryPrepApplication,
    restricted: true
  });
}

function openInventory() {
  groupInventoryApp ??= new GroupInventoryApplication();

  if (groupInventoryApp.rendered) {
    groupInventoryApp.bringToFront();
    return groupInventoryApp;
  }

  groupInventoryApp.render(true);
  return groupInventoryApp;
}

function toggleInventory() {
  if (groupInventoryApp?.rendered) return groupInventoryApp.close();
  return openInventory();
}

function openPrep(inventoryId = null) {
  if (!game.user.isGM) {
    ui.notifications.warn("Only the GM can open group inventory prep.");
    return null;
  }

  prepApp ??= new GroupInventoryPrepApplication();
  if (inventoryId) prepApp.selectInventory(inventoryId);

  if (prepApp.rendered) {
    prepApp.bringToFront();
    if (inventoryId) prepApp.render(false);
    return prepApp;
  }

  prepApp.render(true);
  return prepApp;
}

function renderOpenApps() {
  for (const app of [groupInventoryApp, prepApp]) {
    if (app?.rendered) app.render(false);
  }
}

function getInventoryState() {
  return normalizeInventoryState(game.settings.get(MODULE_ID, SETTINGS.INVENTORY));
}

function getInventories() {
  return getInventoryState().inventories;
}

function getInventory(id = null) {
  const inventories = getInventories();
  return inventories.find((inventory) => inventory.id === id) ?? inventories[0];
}

function getCatalog() {
  return normalizeCatalog(game.settings.get(MODULE_ID, SETTINGS.CATALOG));
}

function normalizeInventoryState(value = {}) {
  const sourceInventories = Array.isArray(value?.inventories) && value.inventories.length
    ? value.inventories
    : [value && typeof value === "object" ? value : DEFAULT_INVENTORY];
  const usedIds = new Set();
  const inventories = sourceInventories.map((inventory, index) => {
    const normalized = normalizeInventory(inventory, index);
    let id = normalized.id;
    let suffix = 2;

    while (usedIds.has(id)) {
      id = `${normalized.id}-${suffix}`;
      suffix += 1;
    }

    usedIds.add(id);
    return { ...normalized, id };
  });

  return { inventories };
}

function normalizeInventory(value = {}, index = 0) {
  const id = String(value.id || (index === 0 ? DEFAULT_INVENTORY.id : `inventory-${index + 1}`));
  const defaultName = index === 0 ? DEFAULT_INVENTORY.name : `Inventory ${index + 1}`;
  const name = String(value.name || defaultName).trim() || defaultName;
  const rows = clampInteger(value.rows, DEFAULT_INVENTORY.rows, MIN_GRID_SIZE, MAX_GRID_SIZE);
  const columns = clampInteger(value.columns, DEFAULT_INVENTORY.columns, MIN_GRID_SIZE, MAX_GRID_SIZE);
  const backgroundImage = String(value.backgroundImage ?? DEFAULT_INVENTORY.backgroundImage).trim();
  const cells = normalizeInventoryCells(value.cells, columns, rows);
  const items = Array.isArray(value.items)
    ? value.items.map(normalizeInventoryItem).filter(Boolean)
    : [];

  return { id, name, rows, columns, backgroundImage, cells, items };
}

function normalizeInventoryItem(item) {
  if (!item) return null;

  const id = String(item.id || randomId());
  const name = String(item.name || "Loot Item").trim() || "Loot Item";
  const img = String(item.img || DEFAULT_ICON).trim() || DEFAULT_ICON;
  const shapeColumns = clampInteger(item.shapeColumns ?? item.width, 1, 1, MAX_ITEM_SIZE);
  const shapeRows = clampInteger(item.shapeRows ?? item.height, 1, 1, MAX_ITEM_SIZE);
  const cells = normalizeItemCells(item, shapeColumns, shapeRows);
  const x = Math.max(0, Number.parseInt(item.x ?? 0, 10) || 0);
  const y = Math.max(0, Number.parseInt(item.y ?? 0, 10) || 0);
  const rotatable = item.rotatable !== false;
  const rotation = rotatable ? normalizeRotation(item.rotation ?? (item.rotated ? 1 : 0)) : 0;
  const locked = Boolean(item.locked);

  return {
    id,
    catalogId: item.catalogId ? String(item.catalogId) : null,
    name,
    img,
    value: String(item.value ?? "").trim(),
    description: String(item.description ?? "").trim(),
    category: normalizeCategory(item.category),
    shapeColumns,
    shapeRows,
    cells,
    x,
    y,
    rotatable,
    rotation,
    locked
  };
}

function normalizeCatalog(value = {}) {
  const items = Array.isArray(value.items)
    ? value.items.map(normalizeCatalogItem).filter(Boolean)
    : [];

  return { items };
}

function normalizeCatalogItem(item) {
  if (!item) return null;

  const id = String(item.id || randomId());
  const name = String(item.name || "Loot Item").trim() || "Loot Item";
  const img = String(item.img || DEFAULT_ICON).trim() || DEFAULT_ICON;
  const shapeColumns = clampInteger(item.shapeColumns ?? item.width, 1, 1, MAX_ITEM_SIZE);
  const shapeRows = clampInteger(item.shapeRows ?? item.height, 1, 1, MAX_ITEM_SIZE);
  const cells = normalizeItemCells(item, shapeColumns, shapeRows);
  const rotatable = item.rotatable !== false;

  return {
    id,
    name,
    img,
    value: String(item.value ?? "").trim(),
    description: String(item.description ?? "").trim(),
    category: normalizeCategory(item.category),
    shapeColumns,
    shapeRows,
    cells,
    rotatable
  };
}

function normalizeCategory(category) {
  return String(category || DEFAULT_CATEGORY).trim() || DEFAULT_CATEGORY;
}

function normalizeRotation(rotation) {
  const parsed = Number.parseInt(rotation, 10);
  if (!Number.isFinite(parsed)) return 0;
  return ((parsed % 4) + 4) % 4;
}

function normalizeItemCells(item, columns, rows) {
  const selected = normalizeCellList(item.cells, columns, rows);
  if (selected.length) return selected;

  const width = clampInteger(item.width ?? columns, columns, 1, columns);
  const height = clampInteger(item.height ?? rows, rows, 1, rows);
  return fullRectangleCells(width, height);
}

function normalizeInventoryCells(cells, columns, rows) {
  const selected = normalizeCellList(cells, columns, rows);
  return selected.length ? selected : fullRectangleCells(columns, rows);
}

function normalizeCellList(cells, columns, rows) {
  if (!Array.isArray(cells)) return [];

  const seen = new Set();
  const normalized = [];

  for (const cell of cells) {
    const x = Number.parseInt(cell?.x, 10);
    const y = Number.parseInt(cell?.y, 10);
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    if (x < 0 || y < 0 || x >= columns || y >= rows) continue;

    const key = `${x},${y}`;
    if (seen.has(key)) continue;

    seen.add(key);
    normalized.push({ x, y });
  }

  normalized.sort((a, b) => (a.y - b.y) || (a.x - b.x));
  return normalized;
}

function fullRectangleCells(columns, rows) {
  const cells = [];
  for (let y = 0; y < rows; y += 1) {
    for (let x = 0; x < columns; x += 1) {
      cells.push({ x, y });
    }
  }
  return cells;
}

function parseCells(value) {
  try {
    return normalizeCellList(JSON.parse(value || "[]"), MAX_ITEM_SIZE, MAX_ITEM_SIZE);
  } catch (_error) {
    return [];
  }
}

function parseGridCells(value, columns, rows) {
  if (Array.isArray(value)) return normalizeCellList(value, columns, rows);

  try {
    return normalizeCellList(JSON.parse(value || "[]"), columns, rows);
  } catch (_error) {
    return [];
  }
}

function clampInteger(value, fallback, min, max) {
  const parsed = Number.parseInt(value, 10);
  const number = Number.isFinite(parsed) ? parsed : fallback;
  return Math.min(max, Math.max(min, number));
}

function randomId() {
  return foundry.utils.randomID?.() ?? crypto.randomUUID();
}

function html(strings, ...values) {
  return strings.reduce((result, string, index) => {
    const value = index < values.length ? renderHtmlValue(values[index]) : "";
    return result + string + value;
  }, "");
}

function rawHtml(value) {
  return { __imsbRawHtml: String(value ?? "") };
}

function renderHtmlValue(value) {
  if (value && typeof value === "object" && Object.prototype.hasOwnProperty.call(value, "__imsbRawHtml")) {
    return value.__imsbRawHtml;
  }

  return escapeHtml(value);
}

function escapeHtml(value) {
  const div = document.createElement("div");
  div.textContent = value == null ? "" : String(value);
  return div.innerHTML;
}

function cssUrl(value) {
  return `url("${String(value || DEFAULT_ICON).replace(/["\\]/g, "\\$&")}")`;
}

function createSvgElement(tag, attributes = {}) {
  const element = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [key, value] of Object.entries(attributes)) {
    element.setAttribute(key, value);
  }
  return element;
}

function shapeFor(item, rotation = item.rotation) {
  const normalizedRotation = item.rotatable !== false ? normalizeRotation(rotation) : 0;
  const canvasWidth = normalizedRotation % 2 === 0 ? item.shapeColumns : item.shapeRows;
  const canvasHeight = normalizedRotation % 2 === 0 ? item.shapeRows : item.shapeColumns;
  const rotatedCells = item.cells.map((cell) => {
    switch (normalizedRotation) {
      case 1:
        return { x: item.shapeRows - 1 - cell.y, y: cell.x };
      case 2:
        return { x: item.shapeColumns - 1 - cell.x, y: item.shapeRows - 1 - cell.y };
      case 3:
        return { x: cell.y, y: item.shapeColumns - 1 - cell.x };
      default:
        return { ...cell };
    }
  }).sort((a, b) => (a.y - b.y) || (a.x - b.x));

  const minX = Math.min(...rotatedCells.map((cell) => cell.x));
  const minY = Math.min(...rotatedCells.map((cell) => cell.y));
  const maxX = Math.max(...rotatedCells.map((cell) => cell.x));
  const maxY = Math.max(...rotatedCells.map((cell) => cell.y));
  const width = maxX - minX + 1;
  const height = maxY - minY + 1;
  const cells = rotatedCells.map((cell) => ({
    x: cell.x - minX,
    y: cell.y - minY
  }));

  return {
    width,
    height,
    cells,
    rotatedCells,
    offsetX: minX,
    offsetY: minY,
    canvasWidth,
    canvasHeight
  };
}

function footprint(item, rotation = item.rotation) {
  const shape = shapeFor(item, rotation);
  return { width: shape.width, height: shape.height };
}

function absoluteOccupiedCells(item, overrides = {}) {
  const candidate = { ...item, ...overrides };
  const shape = shapeFor(candidate, candidate.rotation);

  return shape.cells.map((cell) => ({
    x: candidate.x + cell.x,
    y: candidate.y + cell.y
  }));
}

function canPlace(item, state, overrides = {}) {
  const candidate = { ...item, ...overrides };
  const shape = shapeFor(candidate, candidate.rotation);

  if (!Number.isFinite(candidate.x) || !Number.isFinite(candidate.y)) return false;
  if (candidate.x < 0 || candidate.y < 0) return false;
  if (candidate.x + shape.width > state.columns) return false;
  if (candidate.y + shape.height > state.rows) return false;

  const occupied = absoluteOccupiedCells(candidate);
  if (occupied.some((cell) => cell.x < 0 || cell.y < 0 || cell.x >= state.columns || cell.y >= state.rows)) {
    return false;
  }

  const activeInventoryCells = new Set(state.cells.map((cell) => `${cell.x},${cell.y}`));
  if (occupied.some((cell) => !activeInventoryCells.has(`${cell.x},${cell.y}`))) {
    return false;
  }

  const otherCells = new Set();
  for (const other of state.items) {
    if (other.id === item.id) continue;
    for (const cell of absoluteOccupiedCells(other)) {
      otherCells.add(`${cell.x},${cell.y}`);
    }
  }

  return occupied.every((cell) => !otherCells.has(`${cell.x},${cell.y}`));
}

function firstOpenSpace(item, state) {
  const size = footprint(item);
  if (size.width > state.columns || size.height > state.rows) return null;

  for (let y = 0; y <= state.rows - size.height; y += 1) {
    for (let x = 0; x <= state.columns - size.width; x += 1) {
      if (canPlace(item, state, { x, y })) return { x, y };
    }
  }

  return null;
}

function formatFootprint(item) {
  const shape = shapeFor(item);
  const cellText = shape.cells.length === 1 ? "cell" : "cells";
  return `${shape.width} x ${shape.height}, ${shape.cells.length} ${cellText}`;
}

function itemTooltip(item) {
  return [
    item.name,
    item.value ? `Value: ${item.value}` : "",
    item.description
  ].filter(Boolean).join("\n");
}

function inventoryGroupKey(item) {
  return [
    item.catalogId || item.name,
    item.name,
    item.value,
    item.description,
    item.img,
    item.category
  ].join("|");
}

function groupedInventoryItems(items) {
  const groups = new Map();

  for (const item of items) {
    const key = inventoryGroupKey(item);
    if (!groups.has(key)) {
      groups.set(key, {
        name: item.name,
        value: item.value,
        items: []
      });
    }

    groups.get(key).items.push(item);
  }

  return [...groups.values()].map((group) => ({
    ...group,
    quantity: group.items.length
  }));
}

function catalogCategories(catalog) {
  return [...new Set(catalog.items.map((item) => item.category))]
    .sort((a, b) => a.localeCompare(b));
}

function tabIdForCategory(category) {
  return `category:${category}`;
}

function categoryFromTabId(tabId) {
  return tabId.startsWith("category:") ? tabId.slice("category:".length) : null;
}

function reduceInventory(action, payload) {
  const state = getInventoryState();

  if (action === "createInventory") return reduceCreateInventory(state, payload);
  if (action === "deleteInventory") return reduceDeleteInventory(state, payload);
  if (action === "transferItem") return reduceTransferItem(state, payload);

  const inventoryId = String(payload.inventoryId || state.inventories[0].id);
  const inventory = state.inventories.find((candidate) => candidate.id === inventoryId);
  if (!inventory) return { ok: false, message: "That inventory no longer exists." };

  let result;

  switch (action) {
    case "resizeGrid":
      result = reduceResizeGrid(inventory, payload);
      break;
    case "clearInventory":
      result = {
        ok: true,
        state: { ...inventory, items: [] }
      };
      break;
    case "addCatalogItem":
      result = reduceAddCatalogItem(inventory, payload);
      break;
    case "moveItem":
      result = reduceMoveItem(inventory, payload);
      break;
    case "rotateItem":
      result = reduceRotateItem(inventory, payload);
      break;
    case "toggleLock":
      result = reduceToggleLock(inventory, payload);
      break;
    case "removeItem":
      result = reduceRemoveItem(inventory, payload);
      break;
    default:
      return { ok: false, message: "Unknown group inventory action." };
  }

  if (!result.ok) return result;

  return {
    ...result,
    inventoryId,
    state: {
      inventories: state.inventories.map((candidate) => (
        candidate.id === inventoryId ? result.state : candidate
      ))
    }
  };
}

function reduceCreateInventory(state, payload) {
  const id = String(payload.id || randomId());
  if (state.inventories.some((inventory) => inventory.id === id)) {
    return { ok: false, message: "An inventory with that id already exists." };
  }

  const number = state.inventories.length + 1;
  const inventory = normalizeInventory({
    ...DEFAULT_INVENTORY,
    id,
    name: String(payload.name || `Inventory ${number}`).trim() || `Inventory ${number}`
  }, number - 1);

  return {
    ok: true,
    inventoryId: inventory.id,
    state: { inventories: [...state.inventories, inventory] }
  };
}

function reduceDeleteInventory(state, payload) {
  if (state.inventories.length <= 1) {
    return { ok: false, message: "The group must have at least one inventory." };
  }

  const inventoryId = String(payload.inventoryId || "");
  if (!state.inventories.some((inventory) => inventory.id === inventoryId)) {
    return { ok: false, message: "That inventory no longer exists." };
  }

  return {
    ok: true,
    inventoryId,
    state: {
      inventories: state.inventories.filter((inventory) => inventory.id !== inventoryId)
    }
  };
}

function reduceTransferItem(state, payload) {
  const sourceInventoryId = String(payload.inventoryId || "");
  const targetInventoryId = String(payload.targetInventoryId || "");
  const sourceInventory = state.inventories.find((inventory) => inventory.id === sourceInventoryId);
  const targetInventory = state.inventories.find((inventory) => inventory.id === targetInventoryId);

  if (!sourceInventory) return { ok: false, message: "That source inventory no longer exists." };
  if (!targetInventory) return { ok: false, message: "That destination inventory no longer exists." };
  if (sourceInventory.id === targetInventory.id) {
    return { ok: false, message: "That item is already in this inventory." };
  }

  const item = sourceInventory.items.find((candidate) => candidate.id === payload.id);
  if (!item) return { ok: false, message: "That inventory item no longer exists." };
  if (item.locked) return { ok: false, message: `${item.name} is locked in place.` };
  if (targetInventory.items.some((candidate) => candidate.id === item.id)) {
    return { ok: false, message: `${item.name} conflicts with an item in ${targetInventory.name}.` };
  }

  const rotations = [item.rotation];
  if (item.rotatable !== false) {
    for (let offset = 1; offset < 4; offset += 1) {
      rotations.push(normalizeRotation(item.rotation + offset));
    }
  }

  let transferredItem = null;
  for (const rotation of rotations) {
    const candidate = { ...item, x: 0, y: 0, rotation };
    const openSpace = firstOpenSpace(candidate, targetInventory);
    if (!openSpace) continue;

    transferredItem = { ...candidate, ...openSpace };
    break;
  }

  if (!transferredItem) {
    return { ok: false, message: `${item.name} does not fit in ${targetInventory.name}.` };
  }

  return {
    ok: true,
    inventoryId: sourceInventory.id,
    targetInventoryId: targetInventory.id,
    targetInventoryName: targetInventory.name,
    transferredItem,
    state: {
      inventories: state.inventories.map((inventory) => {
        if (inventory.id === sourceInventory.id) {
          return {
            ...inventory,
            items: inventory.items.filter((candidate) => candidate.id !== item.id)
          };
        }

        if (inventory.id === targetInventory.id) {
          return {
            ...inventory,
            items: [...inventory.items, transferredItem]
          };
        }

        return inventory;
      })
    }
  };
}

function reduceResizeGrid(state, payload) {
  const name = typeof payload.name === "string"
    ? payload.name.trim() || state.name
    : state.name;
  const rows = clampInteger(payload.rows, state.rows, MIN_GRID_SIZE, MAX_GRID_SIZE);
  const columns = clampInteger(payload.columns, state.columns, MIN_GRID_SIZE, MAX_GRID_SIZE);
  const backgroundImage = typeof payload.backgroundImage === "string"
    ? payload.backgroundImage.trim()
    : state.backgroundImage;
  const cells = Object.prototype.hasOwnProperty.call(payload, "cells")
    ? normalizeInventoryCells(parseGridCells(payload.cells, columns, rows), columns, rows)
    : normalizeInventoryCells(state.cells, columns, rows);
  const nextState = { ...state, name, rows, columns, backgroundImage, cells, items: [] };

  for (const item of state.items) {
    const size = footprint(item);
    if (size.width > columns || size.height > rows) {
      return { ok: false, message: `${item.name} is too large for that grid size.` };
    }

    const placed = {
      ...item,
      x: Math.min(item.x, columns - size.width),
      y: Math.min(item.y, rows - size.height)
    };

    if (!canPlace(placed, nextState)) {
      const openSpace = firstOpenSpace(placed, nextState);
      if (!openSpace) {
        return { ok: false, message: "The current inventory cannot fit into that grid size." };
      }

      placed.x = openSpace.x;
      placed.y = openSpace.y;
    }

    nextState.items.push(placed);
  }

  return { ok: true, state: nextState };
}

function reduceAddCatalogItem(state, payload) {
  const catalogItem = normalizeCatalogItem(payload.item);
  if (!catalogItem) return { ok: false, message: "That loot item is invalid." };

  const item = normalizeInventoryItem({
    ...catalogItem,
    id: randomId(),
    catalogId: catalogItem.id,
    x: 0,
    y: 0,
    rotation: 0
  });
  const nextState = { ...state, items: [...state.items] };
  const openSpace = firstOpenSpace(item, nextState);

  if (!openSpace) {
    return { ok: false, message: `${item.name} does not fit in the group inventory.` };
  }

  nextState.items.push({ ...item, ...openSpace });
  return { ok: true, state: nextState };
}

function reduceMoveItem(state, payload) {
  const item = state.items.find((candidate) => candidate.id === payload.id);
  if (!item) return { ok: false, message: "That inventory item no longer exists." };
  if (item.locked) return { ok: false, message: `${item.name} is locked in place.` };

  const rotation = item.rotatable !== false
    ? normalizeRotation(payload.rotation ?? (payload.rotated != null ? (payload.rotated ? 1 : 0) : item.rotation))
    : 0;
  const x = Number.parseInt(payload.x, 10);
  const y = Number.parseInt(payload.y, 10);

  if (!Number.isFinite(x) || !Number.isFinite(y)) {
    return { ok: false, message: `${item.name} cannot be placed there.` };
  }

  const moved = { ...item, x, y, rotation };

  if (!canPlace(item, state, moved)) {
    return { ok: false, message: `${item.name} cannot be placed there.` };
  }

  return {
    ok: true,
    state: {
      ...state,
      items: state.items.map((candidate) => candidate.id === item.id ? moved : candidate)
    }
  };
}

function reduceRotateItem(state, payload) {
  const item = state.items.find((candidate) => candidate.id === payload.id);
  if (!item) return { ok: false, message: "That inventory item no longer exists." };
  if (item.locked) return { ok: false, message: `${item.name} is locked in place.` };
  if (item.rotatable === false) return { ok: false, message: `${item.name} cannot be rotated.` };

  const rotation = normalizeRotation(item.rotation + 1);
  if (!canPlace(item, state, { rotation })) {
    return { ok: false, message: `${item.name} cannot rotate in that space.` };
  }

  return {
    ok: true,
    state: {
      ...state,
      items: state.items.map((candidate) => {
        if (candidate.id !== item.id) return candidate;
        return { ...candidate, rotation };
      })
    }
  };
}

function reduceToggleLock(state, payload) {
  const item = state.items.find((candidate) => candidate.id === payload.id);
  if (!item) return { ok: false, message: "That inventory item no longer exists." };

  return {
    ok: true,
    lockedItem: { ...item, locked: !item.locked },
    state: {
      ...state,
      items: state.items.map((candidate) => {
        if (candidate.id !== item.id) return candidate;
        return { ...candidate, locked: !candidate.locked };
      })
    }
  };
}

function reduceRemoveItem(state, payload) {
  const removedItem = state.items.find((item) => item.id === payload.id);
  if (!removedItem) return { ok: false, message: "That inventory item no longer exists." };

  return {
    ok: true,
    removedItem,
    state: {
      ...state,
      items: state.items.filter((item) => item.id !== payload.id)
    }
  };
}

async function requestInventoryAction(action, payload = {}) {
  const playerActions = new Set(["moveItem", "rotateItem", "removeItem", "transferItem"]);

  if (!game.user.isGM && !playerActions.has(action)) {
    ui.notifications.warn("Only the GM can change group inventory setup.");
    return false;
  }

  const preview = reduceInventory(action, payload);
  if (!preview.ok) {
    ui.notifications.warn(preview.message);
    renderOpenApps();
    return false;
  }

  if (game.user.isGM) {
    await game.settings.set(MODULE_ID, SETTINGS.INVENTORY, preview.state);
    if (action === "removeItem") {
      await announceRemoval(
        preview.removedItem,
        game.user.name,
        getInventory(preview.inventoryId).name
      );
    }
    if (action === "transferItem") {
      ui.notifications.info(`${preview.transferredItem.name} sent to ${preview.targetInventoryName}.`);
    }
    return true;
  }

  game.socket.emit(`module.${MODULE_ID}`, {
    action,
    payload,
    userId: game.user.id
  });
  if (action === "transferItem") {
    ui.notifications.info(`${preview.transferredItem.name} sent to ${preview.targetInventoryName}.`);
  }
  return true;
}

async function handleSocketMessage(message) {
  if (!game.user.isGM) return;

  const playerActions = new Set(["moveItem", "rotateItem", "removeItem", "transferItem"]);
  if (!playerActions.has(message?.action)) return;

  const result = reduceInventory(message.action, message.payload ?? {});
  if (!result.ok) return;

  await game.settings.set(MODULE_ID, SETTINGS.INVENTORY, result.state);
  if (message.action === "removeItem") {
    const userName = game.users.get(message.userId)?.name ?? "A player";
    await announceRemoval(
      result.removedItem,
      userName,
      getInventory(result.inventoryId).name
    );
  }
}

async function announceRemoval(item, userName, inventoryName = "the group inventory") {
  if (!item) return;

  const value = item.value ? `<p><strong>Value:</strong> ${escapeHtml(item.value)}</p>` : "";
  const content = `
    <div class="imsb-chat-card">
      <p><strong>${escapeHtml(userName)}</strong> removed <strong>${escapeHtml(item.name)}</strong> from <strong>${escapeHtml(inventoryName)}</strong>.</p>
      ${value}
    </div>
  `;

  try {
    await ChatMessage.create({
      speaker: ChatMessage.getSpeaker({ alias: "Group Inventory" }),
      content
    });
  } catch (_error) {
    ui.notifications.info(`${item.name} was removed from the group inventory.`);
  }
}

async function upsertCatalogItem(item) {
  if (!game.user.isGM) return false;

  const catalogItem = normalizeCatalogItem(item);
  const catalog = getCatalog();
  const exists = catalog.items.some((candidate) => candidate.id === catalogItem.id);
  const items = exists
    ? catalog.items.map((candidate) => candidate.id === catalogItem.id ? catalogItem : candidate)
    : [...catalog.items, catalogItem];

  await game.settings.set(MODULE_ID, SETTINGS.CATALOG, { items });
  return true;
}

async function deleteCatalogItem(id) {
  if (!game.user.isGM) return false;

  const catalog = getCatalog();
  const items = catalog.items.filter((candidate) => candidate.id !== id);

  await game.settings.set(MODULE_ID, SETTINGS.CATALOG, { items });
  return true;
}

function chooseImage(input, preview) {
  if (!input) return;

  const Picker = foundry.applications?.apps?.FilePicker ?? globalThis.FilePicker;

  if (!Picker) {
    ui.notifications.warn("Foundry's File Picker is not available.");
    return;
  }

  new Picker({
    type: "image",
    current: input.value,
    callback: (path) => {
      input.value = path;
      if (preview) preview.src = path || DEFAULT_ICON;
      input.dispatchEvent(new Event("change", { bubbles: true }));
    }
  }).render(true);
}

function isTextInputTarget(target) {
  if (!(target instanceof HTMLElement)) return false;
  return Boolean(target.closest("input, textarea, select, [contenteditable='true']"));
}

function normalizeShortcutKey(value) {
  const key = String(value || "").trim().toLowerCase();
  const aliases = {
    esc: "escape",
    spacebar: "space",
    " ": "space",
    del: "delete",
    return: "enter"
  };
  const normalized = aliases[key] ?? key;

  if (/^key[a-z]$/.test(normalized)) return normalized.slice(-1);
  if (/^digit[0-9]$/.test(normalized)) return normalized.slice(-1);
  return normalized;
}

function parseShortcut(value) {
  const tokens = String(value || DEFAULT_OPEN_KEY)
    .split("+")
    .map((token) => token.trim())
    .filter(Boolean);
  const shortcut = {
    alt: false,
    control: false,
    meta: false,
    shift: false,
    key: ""
  };

  for (const token of tokens) {
    const normalized = normalizeShortcutKey(token);
    if (["ctrl", "control"].includes(normalized)) shortcut.control = true;
    else if (["cmd", "command", "meta"].includes(normalized)) shortcut.meta = true;
    else if (["alt", "option"].includes(normalized)) shortcut.alt = true;
    else if (normalized === "shift") shortcut.shift = true;
    else shortcut.key = normalized;
  }

  return shortcut.key ? shortcut : null;
}

function isInventoryShortcutEvent(event) {
  const shortcut = parseShortcut(game.settings.get(MODULE_ID, SETTINGS.OPEN_KEY));
  if (!shortcut) return false;
  if (event.altKey !== shortcut.alt) return false;
  if (event.ctrlKey !== shortcut.control) return false;
  if (event.metaKey !== shortcut.meta) return false;
  if (event.shiftKey !== shortcut.shift) return false;

  return [event.key, event.code]
    .map(normalizeShortcutKey)
    .includes(shortcut.key);
}

function handleInventoryShortcut(event) {
  if (event.repeat || event.defaultPrevented || isTextInputTarget(event.target)) return;
  if (!isInventoryShortcutEvent(event)) return;

  event.preventDefault();
  toggleInventory();
}

function normalizeLockKeyName(value) {
  const key = String(value || DEFAULT_LOCK_KEY).trim().toLowerCase();
  const aliases = {
    ctrl: "control",
    control: "control",
    alt: "alt",
    option: "alt",
    shift: "shift",
    cmd: "meta",
    command: "meta",
    meta: "meta",
    space: " "
  };

  return aliases[key] ?? key;
}

function isLockKeyEvent(event) {
  const configured = normalizeLockKeyName(game.settings.get(MODULE_ID, SETTINGS.LOCK_KEY));
  return normalizeLockKeyName(event.key) === configured || normalizeLockKeyName(event.code) === configured;
}

class GroupInventoryApplication extends ApplicationV2 {
  static DEFAULT_OPTIONS = {
    id: `${MODULE_ID}-group-inventory`,
    classes: ["imsb-app", "imsb-inventory-app"],
    tag: "section",
    window: {
      title: "Group Inventory",
      icon: "fa-solid fa-suitcase",
      resizable: true
    },
    position: {
      width: 860,
      height: 660
    }
  };

  #contextMenu = null;
  #detailPopover = null;
  #detailOutsideHandler = null;
  #hoveredItemId = null;
  #activeInventoryId = null;
  #windowKeyHandler = (event) => this.#handleWindowKeyDown(event);

  async _renderHTML() {
    const inventories = getInventories();
    if (!inventories.some((inventory) => inventory.id === this.#activeInventoryId)) {
      this.#activeInventoryId = inventories[0].id;
    }
    const state = getInventory(this.#activeInventoryId);
    const content = document.createElement("div");
    content.className = "imsb-shell";
    content.innerHTML = html`
      <header class="imsb-toolbar">
        <div>
          <h2>Group Inventory</h2>
          <p>${state.name}: ${state.columns} x ${state.rows} grid, ${state.items.length} item${state.items.length === 1 ? "" : "s"}.${inventories.length > 1 ? " Drag an item onto another tab to send it." : ""}</p>
        </div>
        <div class="imsb-toolbar-actions"></div>
      </header>
      <nav class="imsb-tabs imsb-inventory-tabs" aria-label="Group inventories">
        ${rawHtml(inventories.map((inventory) => html`
          <button
            type="button"
            data-action="switch-inventory"
            data-inventory-id="${inventory.id}"
            class="${inventory.id === state.id ? "is-active" : ""}"
            title="${inventory.id === state.id ? `Viewing ${inventory.name}` : `Switch to ${inventory.name}, or drop an item here to send it`}"
          >
            ${inventory.name}
          </button>
        `).join(""))}
      </nav>
      <div class="imsb-inventory-layout">
        <div class="imsb-board-wrap">
          <div
            class="imsb-board"
            data-inventory-id="${state.id}"
            style="--imsb-columns: ${state.columns}; --imsb-rows: ${state.rows};"
          ></div>
        </div>
        <aside class="imsb-panel">
          <h3>${state.name} Contents</h3>
          <ul class="imsb-contents"></ul>
        </aside>
      </div>
    `;

    const toolbarActions = content.querySelector(".imsb-toolbar-actions");
    if (game.user.isGM) {
      const prepButton = document.createElement("button");
      prepButton.type = "button";
      prepButton.dataset.action = "open-prep";
      prepButton.innerHTML = '<i class="fa-solid fa-boxes-stacked"></i> GM Prep';
      toolbarActions.append(prepButton);
    }

    const board = content.querySelector(".imsb-board");
    board.style.backgroundImage = state.backgroundImage ? cssUrl(state.backgroundImage) : "";
    const activeInventoryCells = new Set(state.cells.map((cell) => `${cell.x},${cell.y}`));
    for (let y = 0; y < state.rows; y += 1) {
      for (let x = 0; x < state.columns; x += 1) {
        const cell = document.createElement("div");
        cell.className = "imsb-cell";
        cell.classList.toggle("is-inactive", !activeInventoryCells.has(`${x},${y}`));
        cell.dataset.x = x;
        cell.dataset.y = y;
        board.append(cell);
      }
    }

    if (!state.items.length) {
      const empty = document.createElement("p");
      empty.className = "imsb-empty";
      empty.textContent = game.user.isGM
        ? "Use GM Prep to add loot to the group inventory."
        : "No group loot has been placed yet.";
      board.append(empty);
    }

    for (const item of state.items) {
      board.append(this.#renderInventoryItem(item));
    }

    const contents = content.querySelector(".imsb-contents");
    for (const group of groupedInventoryItems(state.items)) {
      const li = document.createElement("li");
      li.className = "imsb-content-item";
      li.dataset.itemIds = group.items.map((item) => item.id).join(",");
      li.dataset.itemId = group.items[0].id;
      li.title = itemTooltip(group.items[0]);

      const name = document.createElement("strong");
      name.textContent = `${group.name} x${group.quantity}`;
      li.append(name);

      const meta = document.createElement("span");
      meta.textContent = `Value: ${group.value || "N/A"}`;
      li.append(meta);

      contents.append(li);
    }

    return content;
  }

  #renderInventoryItem(item) {
    const shape = shapeFor(item);
    const element = document.createElement("article");
    element.className = "imsb-item";
    element.classList.toggle("is-locked", item.locked);
    element.dataset.itemId = item.id;
    element.dataset.rotation = item.rotation;
    element.style.gridColumn = `${item.x + 1} / span ${shape.width}`;
    element.style.gridRow = `${item.y + 1} / span ${shape.height}`;
    element.title = itemTooltip(item);

    const art = document.createElement("div");
    art.className = "imsb-item-art";
    element.append(art);

    const shapeGrid = document.createElement("div");
    shapeGrid.className = "imsb-item-shape";
    element.append(shapeGrid);

    const rotateHint = document.createElement("div");
    rotateHint.className = "imsb-rotate-hint";
    rotateHint.textContent = item.rotatable ? "R" : "";
    element.append(rotateHint);

    const lockBadge = document.createElement("div");
    lockBadge.className = "imsb-lock-badge";
    lockBadge.innerHTML = '<i class="fa-solid fa-lock"></i>';
    lockBadge.title = "Locked in place";
    element.append(lockBadge);

    this.#populateItemShape(element, item, item.rotation);
    return element;
  }

  #populateItemShape(element, item, rotation) {
    const normalizedRotation = normalizeRotation(rotation);
    const shape = shapeFor(item, normalizedRotation);
    const occupied = new Set(shape.cells.map((cell) => `${cell.x},${cell.y}`));
    const shapeGrid = element.querySelector(".imsb-item-shape");

    element.dataset.rotation = normalizedRotation;
    element.style.setProperty("--imsb-shape-columns", shape.width);
    element.style.setProperty("--imsb-shape-rows", shape.height);
    this.#populateItemArt(element, item, shape, normalizedRotation);
    shapeGrid.replaceChildren();

    for (let y = 0; y < shape.height; y += 1) {
      for (let x = 0; x < shape.width; x += 1) {
        const cell = document.createElement("div");
        const isOccupied = occupied.has(`${x},${y}`);
        cell.className = `imsb-shape-cell${isOccupied ? " is-occupied" : ""}`;
        if (isOccupied) {
          cell.dataset.occupied = "true";
        }
        shapeGrid.append(cell);
      }
    }
  }

  #populateItemArt(element, item, shape, rotation) {
    const art = element.querySelector(".imsb-item-art");
    const svg = createSvgElement("svg", {
      "aria-hidden": "true",
      preserveAspectRatio: "none",
      viewBox: `${shape.offsetX} ${shape.offsetY} ${shape.width} ${shape.height}`
    });
    const clipId = `imsb-clip-${item.id.replace(/[^a-zA-Z0-9_-]/g, "")}-${rotation}`;
    const defs = createSvgElement("defs");
    const clipPath = createSvgElement("clipPath", {
      id: clipId,
      clipPathUnits: "userSpaceOnUse"
    });

    for (const cell of item.cells) {
      clipPath.append(createSvgElement("rect", {
        x: cell.x,
        y: cell.y,
        width: 1,
        height: 1
      }));
    }

    defs.append(clipPath);
    svg.append(defs);

    const group = createSvgElement("g");
    if (item.rotatable !== false) {
      if (rotation === 1) group.setAttribute("transform", `matrix(0 1 -1 0 ${item.shapeRows} 0)`);
      if (rotation === 2) group.setAttribute("transform", `matrix(-1 0 0 -1 ${item.shapeColumns} ${item.shapeRows})`);
      if (rotation === 3) group.setAttribute("transform", `matrix(0 -1 1 0 0 ${item.shapeColumns})`);
    }

    const image = createSvgElement("image", {
      href: item.img,
      x: 0,
      y: 0,
      width: item.shapeColumns,
      height: item.shapeRows,
      preserveAspectRatio: "none",
      "clip-path": `url(#${clipId})`
    });

    group.append(image);
    svg.append(group);
    art.replaceChildren(svg);
  }

  _replaceHTML(result, content) {
    this.#hideContextMenu();
    this.#hideDetailPopover();
    window.removeEventListener("keydown", this.#windowKeyHandler);
    content.replaceChildren(result);
    this.#activateListeners(content);
    window.addEventListener("keydown", this.#windowKeyHandler);
  }

  async _onClose(options) {
    this.#hideContextMenu();
    this.#hideDetailPopover();
    window.removeEventListener("keydown", this.#windowKeyHandler);
    return super._onClose?.(options);
  }

  #activateListeners(content) {
    content.querySelector("[data-action='open-prep']")?.addEventListener(
      "click",
      () => openPrep(this.#activeInventoryId)
    );
    content.querySelectorAll("[data-action='switch-inventory']").forEach((button) => {
      button.addEventListener("click", () => {
        this.#activeInventoryId = button.dataset.inventoryId;
        this.#hoveredItemId = null;
        this.render(false);
      });
    });
    content.addEventListener("click", () => this.#hideContextMenu());

    content.querySelectorAll(".imsb-item").forEach((itemElement) => {
      itemElement.addEventListener("pointerdown", (event) => this.#beginDrag(event, itemElement));
      itemElement.addEventListener("contextmenu", (event) => this.#showContextMenu(event, itemElement));
      itemElement.addEventListener("pointerover", () => {
        this.#hoveredItemId = itemElement.dataset.itemId;
        this.#setLinkedHover(content, itemElement.dataset.itemId, true);
      });
      itemElement.addEventListener("pointerout", (event) => {
        if (!itemElement.contains(event.relatedTarget)) {
          this.#hoveredItemId = null;
          this.#setLinkedHover(content, itemElement.dataset.itemId, false);
        }
      });
    });

    content.querySelectorAll(".imsb-content-item").forEach((contentItem) => {
      contentItem.addEventListener("pointerover", () => {
        this.#setLinkedHover(content, contentItem.dataset.itemIds, true);
      });
      contentItem.addEventListener("pointerout", (event) => {
        if (!contentItem.contains(event.relatedTarget)) {
          this.#setLinkedHover(content, contentItem.dataset.itemIds, false);
        }
      });
      contentItem.addEventListener("click", (event) => {
        const item = getInventory(this.#activeInventoryId).items
          .find((candidate) => candidate.id === contentItem.dataset.itemId);
        if (!item) return;

        event.preventDefault();
        this.#showItemDetails(item, contentItem);
      });
    });
  }

  #setLinkedHover(content, itemIds, active) {
    const ids = new Set(String(itemIds || "").split(",").filter(Boolean));
    content.querySelectorAll("[data-item-id]").forEach((element) => {
      if (ids.has(element.dataset.itemId)) element.classList.toggle("is-linked-hover", active);
    });

    content.querySelectorAll("[data-item-ids]").forEach((element) => {
      const rowIds = String(element.dataset.itemIds || "").split(",").filter(Boolean);
      if (rowIds.some((id) => ids.has(id))) element.classList.toggle("is-linked-hover", active);
    });
  }

  #handleWindowKeyDown(event) {
    if (event.repeat || isTextInputTarget(event.target)) return;
    if (!this.#hoveredItemId) return;

    const item = getInventory(this.#activeInventoryId).items
      .find((candidate) => candidate.id === this.#hoveredItemId);
    if (!item) return;

    if (game.user.isGM && isLockKeyEvent(event)) {
      event.preventDefault();
      requestInventoryAction("toggleLock", {
        inventoryId: this.#activeInventoryId,
        id: item.id
      });
      ui.notifications.info(`${item.name} ${item.locked ? "unlocked" : "locked"} in place.`);
      return;
    }

    if (event.key.toLowerCase() !== "r" || !item.rotatable) return;

    event.preventDefault();
    requestInventoryAction("rotateItem", {
      inventoryId: this.#activeInventoryId,
      id: item.id
    });
  }

  #showContextMenu(event, itemElement) {
    event.preventDefault();
    event.stopPropagation();

    const item = getInventory(this.#activeInventoryId).items
      .find((candidate) => candidate.id === itemElement.dataset.itemId);
    if (!item) return;

    this.#hideContextMenu();

    const targetInventories = getInventories()
      .filter((inventory) => inventory.id !== this.#activeInventoryId);
    const transferButtons = targetInventories.map((inventory) => html`
      <button
        type="button"
        data-action="transfer-item"
        data-target-inventory-id="${inventory.id}"
        title="Send ${item.name} to ${inventory.name}"
      >
        <i class="fa-solid fa-arrow-right-arrow-left"></i>
        Send to ${inventory.name}
      </button>
    `).join("");
    const menu = document.createElement("div");
    menu.className = "imsb-context-menu";
    menu.style.left = `${event.clientX}px`;
    menu.style.top = `${event.clientY}px`;
    menu.innerHTML = html`
      ${targetInventories.length ? rawHtml(`
        <p class="imsb-context-menu-heading">Send item</p>
        ${transferButtons}
        <hr>
      `) : ""}
      <button type="button" data-action="remove-item">
        <i class="fa-solid fa-trash"></i>
        Remove ${item.name}
      </button>
    `;

    menu.querySelectorAll("[data-action='transfer-item']").forEach((button) => {
      button.addEventListener("click", async (clickEvent) => {
        clickEvent.preventDefault();
        this.#hideContextMenu();
        await requestInventoryAction("transferItem", {
          inventoryId: this.#activeInventoryId,
          targetInventoryId: button.dataset.targetInventoryId,
          id: item.id
        });
      });
    });

    menu.querySelector("[data-action='remove-item']").addEventListener("click", async (clickEvent) => {
      clickEvent.preventDefault();
      this.#hideContextMenu();
      await requestInventoryAction("removeItem", {
        inventoryId: this.#activeInventoryId,
        id: item.id
      });
    });

    document.body.append(menu);
    const menuRect = menu.getBoundingClientRect();
    menu.style.left = `${Math.max(8, Math.min(event.clientX, window.innerWidth - menuRect.width - 8))}px`;
    menu.style.top = `${Math.max(8, Math.min(event.clientY, window.innerHeight - menuRect.height - 8))}px`;
    this.#contextMenu = menu;
  }

  #hideContextMenu() {
    this.#contextMenu?.remove();
    this.#contextMenu = null;
  }

  #showItemDetails(item, anchor) {
    this.#hideContextMenu();
    this.#hideDetailPopover();

    const rect = anchor.getBoundingClientRect();
    const popover = document.createElement("aside");
    popover.className = "imsb-detail-popover";
    popover.innerHTML = html`
      <header>
        <img src="${item.img}" alt="">
        <div>
          <h3>${item.name}</h3>
          <p>Value: ${item.value || "N/A"}${item.locked ? " | Locked" : ""}</p>
        </div>
        <button type="button" data-action="close-detail" title="Close"><i class="fa-solid fa-xmark"></i></button>
      </header>
      <div class="imsb-detail-body">
        ${item.description ? item.description : "No description set."}
      </div>
    `;

    document.body.append(popover);

    const popoverRect = popover.getBoundingClientRect();
    const left = Math.min(window.innerWidth - popoverRect.width - 12, Math.max(12, rect.left));
    const top = Math.min(window.innerHeight - popoverRect.height - 12, Math.max(12, rect.bottom + 8));
    popover.style.left = `${left}px`;
    popover.style.top = `${top}px`;

    popover.querySelector("[data-action='close-detail']").addEventListener("click", () => this.#hideDetailPopover());

    this.#detailOutsideHandler = (event) => {
      if (popover.contains(event.target)) return;
      this.#hideDetailPopover();
    };
    window.setTimeout(() => document.addEventListener("pointerdown", this.#detailOutsideHandler), 0);
    this.#detailPopover = popover;
  }

  #hideDetailPopover() {
    if (this.#detailOutsideHandler) {
      document.removeEventListener("pointerdown", this.#detailOutsideHandler);
      this.#detailOutsideHandler = null;
    }

    this.#detailPopover?.remove();
    this.#detailPopover = null;
  }

  #beginDrag(event, itemElement) {
    if (event.button !== 0) return;
    if (event.target.closest("button")) return;

    const state = getInventory(this.#activeInventoryId);
    const item = state.items.find((candidate) => candidate.id === itemElement.dataset.itemId);
    if (!item) return;

    event.preventDefault();
    this.#hideContextMenu();

    if (item.locked) {
      this.#showItemDetails(item, itemElement);
      return;
    }

    const board = itemElement.closest(".imsb-board");
    const shell = board.closest(".imsb-shell");
    const cell = board.querySelector(".imsb-cell");
    const boardRect = board.getBoundingClientRect();
    const cellRect = cell.getBoundingClientRect();
    const cellWidth = cellRect.width;
    const cellHeight = cellRect.height;
    const offsetX = event.clientX - (boardRect.left + item.x * cellWidth);
    const offsetY = event.clientY - (boardRect.top + item.y * cellHeight);
    const drag = {
      x: item.x,
      y: item.y,
      rotation: item.rotation,
      valid: true,
      targetInventoryId: null
    };
    let lastClientX = event.clientX;
    let lastClientY = event.clientY;
    let renderedRotation = drag.rotation;
    let transferTarget = null;

    itemElement.classList.add("is-dragging");
    itemElement.setPointerCapture(event.pointerId);

    const updateTransferTarget = (clientX, clientY) => {
      const candidate = document.elementFromPoint(clientX, clientY)
        ?.closest?.("[data-action='switch-inventory']");
      const nextTarget = candidate
        && shell.contains(candidate)
        && candidate.dataset.inventoryId !== this.#activeInventoryId
        ? candidate
        : null;

      if (transferTarget !== nextTarget) {
        transferTarget?.classList.remove("is-transfer-target");
        nextTarget?.classList.add("is-transfer-target");
        transferTarget = nextTarget;
      }

      drag.targetInventoryId = nextTarget?.dataset.inventoryId ?? null;
      return Boolean(nextTarget);
    };

    const updatePreview = (clientX, clientY) => {
      if (updateTransferTarget(clientX, clientY)) {
        itemElement.classList.remove("is-invalid");
        return;
      }

      const size = footprint(item, drag.rotation);
      const maxX = state.columns - size.width;
      const maxY = state.rows - size.height;
      drag.x = Math.min(maxX, Math.max(0, Math.round((clientX - boardRect.left - offsetX) / cellWidth)));
      drag.y = Math.min(maxY, Math.max(0, Math.round((clientY - boardRect.top - offsetY) / cellHeight)));
      drag.valid = canPlace(item, state, drag);

      itemElement.style.gridColumn = `${drag.x + 1} / span ${size.width}`;
      itemElement.style.gridRow = `${drag.y + 1} / span ${size.height}`;
      itemElement.classList.toggle("is-invalid", !drag.valid);

      if (renderedRotation !== drag.rotation) {
        this.#populateItemShape(itemElement, item, drag.rotation);
        renderedRotation = drag.rotation;
      }
    };

    const onPointerMove = (moveEvent) => {
      lastClientX = moveEvent.clientX;
      lastClientY = moveEvent.clientY;
      updatePreview(lastClientX, lastClientY);
    };

    const onKeyDown = (keyEvent) => {
      if (keyEvent.key.toLowerCase() !== "r" || item.rotatable === false || isTextInputTarget(keyEvent.target)) return;

      keyEvent.preventDefault();
      drag.rotation = normalizeRotation(drag.rotation + 1);
      updatePreview(lastClientX, lastClientY);
    };

    const finish = async () => {
      itemElement.classList.remove("is-dragging");
      itemElement.releasePointerCapture(event.pointerId);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", finish);
      window.removeEventListener("keydown", onKeyDown);
      transferTarget?.classList.remove("is-transfer-target");

      if (drag.targetInventoryId) {
        await requestInventoryAction("transferItem", {
          inventoryId: this.#activeInventoryId,
          targetInventoryId: drag.targetInventoryId,
          id: item.id
        });
        return;
      }

      if (!drag.valid) {
        ui.notifications.warn(`${item.name} cannot be placed there.`);
        this.render(false);
        return;
      }

      const changed = drag.x !== item.x || drag.y !== item.y || drag.rotation !== item.rotation;
      if (!changed) {
        this.#showItemDetails(item, itemElement);
        return;
      }

      await requestInventoryAction("moveItem", {
        inventoryId: this.#activeInventoryId,
        id: item.id,
        x: drag.x,
        y: drag.y,
        rotation: drag.rotation
      });
    };

    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", finish, { once: true });
    window.addEventListener("keydown", onKeyDown);
  }
}

class GroupInventoryPrepApplication extends ApplicationV2 {
  static DEFAULT_OPTIONS = {
    id: `${MODULE_ID}-prep`,
    classes: ["imsb-app", "imsb-prep-app"],
    tag: "section",
    window: {
      title: "Group Inventory Prep",
      icon: "fa-solid fa-boxes-stacked",
      resizable: true
    },
    position: {
      width: 920,
      height: 760
    }
  };

  #activeTab = "setup";
  #activeInventoryId = null;

  selectInventory(inventoryId) {
    this.#activeInventoryId = inventoryId;
  }

  async _renderHTML() {
    const inventories = getInventories();
    if (!inventories.some((inventory) => inventory.id === this.#activeInventoryId)) {
      this.#activeInventoryId = inventories[0].id;
    }
    const state = getInventory(this.#activeInventoryId);
    const catalog = getCatalog();
    const categories = catalogCategories(catalog);
    const tabs = [
      { id: "setup", label: "Setup" },
      { id: "new", label: "New Item" },
      { id: "all", label: "All Loot" },
      ...categories.map((category) => ({ id: tabIdForCategory(category), label: category }))
    ];

    if (!tabs.some((tab) => tab.id === this.#activeTab)) this.#activeTab = "setup";

    const content = document.createElement("div");
    content.className = "imsb-shell imsb-prep";
    content.innerHTML = html`
      <header class="imsb-toolbar">
        <div>
          <h2>GM Loot Prep</h2>
          <p>Editing ${state.name}</p>
        </div>
      </header>
      ${this.#activeTab !== "setup" ? rawHtml(`
        <div class="imsb-inventory-tab-row">
          <nav class="imsb-tabs imsb-inventory-tabs" aria-label="Target inventory">
            ${inventories.map((inventory) => html`
              <button
                type="button"
                data-action="switch-inventory"
                data-inventory-id="${inventory.id}"
                class="${inventory.id === state.id ? "is-active" : ""}"
              >
                ${inventory.name}
              </button>
            `).join("")}
          </nav>
        </div>
      `) : ""}
      <nav class="imsb-tabs" aria-label="Group inventory prep tabs">
        ${rawHtml(tabs.map((tab) => html`
          <button type="button" data-action="switch-tab" data-tab="${tab.id}" class="${tab.id === this.#activeTab ? "is-active" : ""}">
            ${tab.label}
          </button>
        `).join(""))}
      </nav>
      <div class="imsb-prep-body"></div>
    `;

    const body = content.querySelector(".imsb-prep-body");
    if (this.#activeTab === "setup") {
      body.classList.add("imsb-prep-body--setup");
      body.append(this.#renderSetupTab(state, inventories));
    } else if (this.#activeTab === "new") {
      body.append(this.#renderNewItemTab());
    } else {
      const category = categoryFromTabId(this.#activeTab);
      const items = this.#activeTab === "all"
        ? catalog.items
        : catalog.items.filter((item) => item.category === category);
      body.append(this.#renderCatalogTab(
        items,
        this.#activeTab === "all" ? "All Loot" : category,
        state
      ));
    }

    return content;
  }

  #renderSetupTab(state, inventories) {
    const wrapper = document.createElement("section");
    wrapper.className = "imsb-setup-workspace";
    wrapper.innerHTML = html`
      <aside class="imsb-card imsb-setup-sidebar">
        <div class="imsb-setup-sidebar-heading">
          <div>
            <h3>Inventories</h3>
            <p class="imsb-muted">${inventories.length} configured</p>
          </div>
          <button type="button" data-action="create-inventory" title="Add another inventory">
            <i class="fa-solid fa-plus"></i>
          </button>
        </div>
        <nav class="imsb-inventory-list" aria-label="Inventories to configure">
          ${rawHtml(inventories.map((inventory) => html`
            <button
              type="button"
              data-action="switch-inventory"
              data-inventory-id="${inventory.id}"
              class="${inventory.id === state.id ? "is-active" : ""}"
            >
              <strong>${inventory.name}</strong>
              <span>${inventory.columns} x ${inventory.rows} | ${inventory.items.length} item${inventory.items.length === 1 ? "" : "s"}</span>
            </button>
          `).join(""))}
        </nav>
      </aside>
      <form class="imsb-card imsb-grid-form imsb-setup-editor" data-action="resize-grid">
        <div class="imsb-setup-editor-heading">
          <div>
            <h3>Inventory Setup</h3>
            <p class="imsb-muted">Edit the selected inventory's layout and artwork.</p>
          </div>
        </div>
        <div class="imsb-setup-fields">
          <label>
            Inventory Name
            <input type="text" name="name" value="${state.name}" placeholder="Backpack" required>
          </label>
          <label>
            Columns
            <input type="number" name="columns" min="${MIN_GRID_SIZE}" max="${MAX_GRID_SIZE}" value="${state.columns}">
          </label>
          <label>
            Rows
            <input type="number" name="rows" min="${MIN_GRID_SIZE}" max="${MAX_GRID_SIZE}" value="${state.rows}">
          </label>
        </div>
        <label class="imsb-description-field">
          Background Image
          <span class="imsb-image-field">
            <img class="imsb-image-preview" src="${state.backgroundImage || DEFAULT_ICON}" alt="">
            <input type="text" name="backgroundImage" value="${state.backgroundImage}" placeholder="icons/backgrounds/example.webp">
            <button type="button" data-action="pick-image" data-image-input="backgroundImage" title="Choose background image">
              <i class="fa-solid fa-folder-open"></i>
            </button>
          </span>
        </label>
        <input type="hidden" name="cells" value="${JSON.stringify(state.cells)}">
        ${rawHtml(inventoryShapeEditorMarkup(state))}
        <div class="imsb-actions">
          <button type="submit"><i class="fa-solid fa-floppy-disk"></i> Save Setup</button>
          <button type="button" data-action="clear-inventory"><i class="fa-solid fa-broom"></i> Clear Placed Items</button>
          ${inventories.length > 1 ? rawHtml(`
            <button type="button" data-action="delete-inventory">
              <i class="fa-solid fa-trash"></i> Delete Inventory
            </button>
          `) : ""}
        </div>
      </form>
    `;
    return wrapper;
  }

  #renderNewItemTab() {
    const wrapper = document.createElement("section");
    wrapper.className = "imsb-catalog";
    wrapper.innerHTML = html`
      <form class="imsb-card imsb-catalog-form" data-action="upsert-catalog-item">
        <h3>New Loot Item</h3>
        ${rawHtml(catalogFormFields({
          id: "",
          name: "",
          img: DEFAULT_ICON,
          value: "",
          description: "",
          category: DEFAULT_CATEGORY,
          shapeColumns: 1,
          shapeRows: 1,
          cells: [{ x: 0, y: 0 }],
          rotatable: true
        }))}
        <div class="imsb-actions">
          <button type="submit"><i class="fa-solid fa-plus"></i> Add to Catalog</button>
        </div>
      </form>
    `;
    return wrapper;
  }

  #renderCatalogTab(items, title, inventory) {
    const wrapper = document.createElement("section");
    wrapper.className = "imsb-catalog";
    wrapper.innerHTML = html`
      <h3>${title}</h3>
      <div class="imsb-catalog-list"></div>
    `;

    const list = wrapper.querySelector(".imsb-catalog-list");
    if (!items.length) {
      const empty = document.createElement("p");
      empty.className = "imsb-muted";
      empty.textContent = "No loot items in this tab yet.";
      list.append(empty);
      return wrapper;
    }

    for (const item of items) {
      const form = document.createElement("form");
      form.className = "imsb-card imsb-catalog-item";
      form.dataset.action = "upsert-catalog-item";
      form.dataset.itemId = item.id;
      form.innerHTML = html`
        <div class="imsb-catalog-heading">
          <img src="${item.img}" alt="">
          <div>
            <h4>${item.name}</h4>
            <p>${item.category} | ${formatFootprint(item)}${item.value ? ` | ${item.value}` : ""}</p>
          </div>
        </div>
        ${rawHtml(catalogFormFields(item))}
        <div class="imsb-actions">
          <button type="submit"><i class="fa-solid fa-floppy-disk"></i> Update</button>
          <button type="button" data-action="add-to-inventory" data-item-id="${item.id}">
            <i class="fa-solid fa-arrow-right"></i> Place in ${inventory.name}
          </button>
          <button type="button" data-action="delete-catalog-item" data-item-id="${item.id}">
            <i class="fa-solid fa-trash"></i> Delete
          </button>
        </div>
      `;
      list.append(form);
    }

    return wrapper;
  }

  _replaceHTML(result, content) {
    content.replaceChildren(result);
    this.#activateListeners(content);
  }

  #activateListeners(content) {
    content.querySelectorAll("[data-action='switch-inventory']").forEach((button) => {
      button.addEventListener("click", () => {
        this.#activeInventoryId = button.dataset.inventoryId;
        this.render(false);
      });
    });

    content.querySelector("[data-action='create-inventory']")?.addEventListener("click", async () => {
      const inventoryId = randomId();
      const number = getInventories().length + 1;
      const created = await requestInventoryAction("createInventory", {
        id: inventoryId,
        name: `Inventory ${number}`
      });

      if (created) {
        this.#activeInventoryId = inventoryId;
        this.#activeTab = "setup";
        this.render(false);
      }
    });

    content.querySelectorAll("[data-action='switch-tab']").forEach((button) => {
      button.addEventListener("click", () => {
        this.#activeTab = button.dataset.tab;
        this.render(false);
      });
    });

    content.querySelector("[data-action='resize-grid']")?.addEventListener("submit", async (event) => {
      event.preventDefault();
      const data = new FormData(event.currentTarget);
      await requestInventoryAction("resizeGrid", {
        inventoryId: this.#activeInventoryId,
        name: data.get("name"),
        columns: data.get("columns"),
        rows: data.get("rows"),
        backgroundImage: data.get("backgroundImage"),
        cells: data.get("cells")
      });
    });

    content.querySelector("[data-action='clear-inventory']")?.addEventListener("click", () => {
      requestInventoryAction("clearInventory", { inventoryId: this.#activeInventoryId });
    });

    content.querySelector("[data-action='delete-inventory']")?.addEventListener("click", async () => {
      const inventory = getInventory(this.#activeInventoryId);
      if (!window.confirm(`Delete "${inventory.name}" and all items placed in it?`)) return;

      const nextInventory = getInventories().find((candidate) => candidate.id !== inventory.id);
      const deleted = await requestInventoryAction("deleteInventory", {
        inventoryId: inventory.id
      });

      if (deleted && nextInventory) {
        this.#activeInventoryId = nextInventory.id;
        this.render(false);
      }
    });

    content.querySelectorAll("form[data-action='resize-grid'] input[name='columns'], form[data-action='resize-grid'] input[name='rows']").forEach((input) => {
      input.addEventListener("change", () => refreshInventoryShapeEditor(input.closest("form")));
    });

    content.querySelectorAll(".imsb-inventory-shape-editor").forEach((editor) => {
      editor.addEventListener("click", (event) => {
        const button = event.target.closest("[data-inventory-cell]");
        if (!button) return;

        event.preventDefault();
        toggleInventoryCell(button.closest("form"), Number(button.dataset.x), Number(button.dataset.y));
      });
    });

    content.querySelectorAll("[data-action='upsert-catalog-item']").forEach((form) => {
      form.addEventListener("submit", async (event) => {
        event.preventDefault();
        const item = readCatalogForm(event.currentTarget);
        await upsertCatalogItem(item);
      });
    });

    content.querySelectorAll("[data-action='add-to-inventory']").forEach((button) => {
      button.addEventListener("click", async () => {
        const item = getCatalog().items.find((candidate) => candidate.id === button.dataset.itemId);
        if (!item) {
          ui.notifications.warn("That loot item no longer exists.");
          return;
        }

        await requestInventoryAction("addCatalogItem", {
          inventoryId: this.#activeInventoryId,
          item
        });
      });
    });

    content.querySelectorAll("[data-action='delete-catalog-item']").forEach((button) => {
      button.addEventListener("click", async () => {
        await deleteCatalogItem(button.dataset.itemId);
      });
    });

    content.querySelectorAll("[data-action='pick-image']").forEach((button) => {
      button.addEventListener("click", () => {
        const form = button.closest("form");
        const inputName = button.dataset.imageInput || "img";
        const input = form.querySelector(`input[name="${inputName}"]`);
        const preview = button.closest(".imsb-image-field")?.querySelector(".imsb-image-preview")
          ?? form.querySelector(".imsb-image-preview");
        chooseImage(input, preview);
      });
    });

    content.querySelectorAll("input[name='img'], input[name='backgroundImage']").forEach((input) => {
      const refreshImagePreview = () => {
        const form = input.closest("form");
        const preview = input.closest(".imsb-image-field")?.querySelector(".imsb-image-preview")
          ?? form.querySelector(".imsb-image-preview");
        if (preview) preview.src = input.value || DEFAULT_ICON;
        if (input.name === "img") applyShapeEditorImages(form);
        if (input.name === "backgroundImage") applyInventoryShapeEditorImages(form);
      };

      input.addEventListener("change", refreshImagePreview);
      input.addEventListener("input", refreshImagePreview);
    });

    content.querySelectorAll("input[name='shapeColumns'], input[name='shapeRows']").forEach((input) => {
      input.addEventListener("change", () => refreshShapeEditor(input.closest("form")));
    });

    content.querySelectorAll(".imsb-shape-editor").forEach((editor) => {
      editor.addEventListener("click", (event) => {
        const button = event.target.closest("[data-shape-cell]");
        if (!button) return;

        event.preventDefault();
        toggleShapeCell(button.closest("form"), Number(button.dataset.x), Number(button.dataset.y));
      });
    });

    content.querySelectorAll("form[data-action='upsert-catalog-item']").forEach((form) => {
      applyShapeEditorImages(form);
    });
  }
}

function catalogFormFields(item) {
  const normalized = normalizeCatalogFormItem(item);

  return html`
    <input type="hidden" name="id" value="${normalized.id}">
    <div class="imsb-field-row">
      <label>
        Name
        <input type="text" name="name" value="${normalized.name}" placeholder="Green Herb" required>
      </label>
      <label>
        Category
        <input type="text" name="category" value="${normalized.category}" placeholder="Herbs">
      </label>
    </div>
    <div class="imsb-field-row">
      <label>
        Value
        <input type="text" name="value" value="${normalized.value}" placeholder="50 gp">
      </label>
      <label>
        Image
        <span class="imsb-image-field">
          <img class="imsb-image-preview" src="${normalized.img || DEFAULT_ICON}" alt="">
          <input type="text" name="img" value="${normalized.img || DEFAULT_ICON}" placeholder="icons/svg/item-bag.svg">
          <button type="button" data-action="pick-image" title="Choose image">
            <i class="fa-solid fa-folder-open"></i>
          </button>
        </span>
      </label>
    </div>
    <label class="imsb-description-field">
      Description
      <textarea name="description" rows="3" placeholder="Short loot description.">${normalized.description}</textarea>
    </label>
    <div class="imsb-field-row imsb-small-fields">
      <label>
        Shape Columns
        <input type="number" name="shapeColumns" min="1" max="${MAX_ITEM_SIZE}" value="${normalized.shapeColumns}">
      </label>
      <label>
        Shape Rows
        <input type="number" name="shapeRows" min="1" max="${MAX_ITEM_SIZE}" value="${normalized.shapeRows}">
      </label>
      <label class="imsb-checkbox">
        <input type="checkbox" name="rotatable" ${normalized.rotatable !== false ? "checked" : ""}>
        Rotatable
      </label>
    </div>
    <input type="hidden" name="cells" value="${JSON.stringify(normalized.cells)}">
    ${rawHtml(shapeEditorMarkup(normalized))}
  `;
}

function normalizeCatalogFormItem(item) {
  const shapeColumns = clampInteger(item.shapeColumns ?? item.width, 1, 1, MAX_ITEM_SIZE);
  const shapeRows = clampInteger(item.shapeRows ?? item.height, 1, 1, MAX_ITEM_SIZE);
  const cells = normalizeItemCells(item, shapeColumns, shapeRows);

  return {
    id: String(item.id || randomId()),
    name: String(item.name ?? "").trim(),
    img: String(item.img || DEFAULT_ICON).trim() || DEFAULT_ICON,
    value: String(item.value ?? "").trim(),
    description: String(item.description ?? "").trim(),
    category: normalizeCategory(item.category),
    shapeColumns,
    shapeRows,
    cells,
    rotatable: item.rotatable !== false
  };
}

function shapeEditorMarkup(item) {
  const cells = new Set(item.cells.map((cell) => `${cell.x},${cell.y}`));
  const buttons = [];

  for (let y = 0; y < item.shapeRows; y += 1) {
    for (let x = 0; x < item.shapeColumns; x += 1) {
      const active = cells.has(`${x},${y}`);
      buttons.push(html`
        <button
          type="button"
          data-shape-cell
          data-x="${x}"
          data-y="${y}"
          class="${active ? "is-active" : ""}"
          style="background-image: ${cssUrl(item.img)}; background-size: ${item.shapeColumns * SHAPE_EDITOR_CELL_SIZE}px ${item.shapeRows * SHAPE_EDITOR_CELL_SIZE}px; background-position: ${-x * SHAPE_EDITOR_CELL_SIZE}px ${-y * SHAPE_EDITOR_CELL_SIZE}px;"
          title="Toggle footprint cell"
        ></button>
      `);
    }
  }

  return html`
    <div class="imsb-shape-builder">
      <div>
        <strong>Shape Footprint</strong>
        <p class="imsb-muted">Click squares to choose the occupied cells.</p>
      </div>
      <div class="imsb-shape-editor" style="--imsb-shape-columns: ${item.shapeColumns}; --imsb-shape-rows: ${item.shapeRows};">
        ${rawHtml(buttons.join(""))}
      </div>
    </div>
  `;
}

function inventoryShapeEditorMarkup(state) {
  const activeCells = new Set(state.cells.map((cell) => `${cell.x},${cell.y}`));
  const buttons = [];

  for (let y = 0; y < state.rows; y += 1) {
    for (let x = 0; x < state.columns; x += 1) {
      const active = activeCells.has(`${x},${y}`);
      buttons.push(html`
        <button
          type="button"
          data-inventory-cell
          data-x="${x}"
          data-y="${y}"
          class="${active ? "is-active" : ""}"
          style="background-image: ${state.backgroundImage ? cssUrl(state.backgroundImage) : "none"}; background-size: ${state.columns * INVENTORY_SHAPE_EDITOR_CELL_SIZE}px ${state.rows * INVENTORY_SHAPE_EDITOR_CELL_SIZE}px; background-position: ${-x * INVENTORY_SHAPE_EDITOR_CELL_SIZE}px ${-y * INVENTORY_SHAPE_EDITOR_CELL_SIZE}px;"
          title="Toggle inventory cell"
        ></button>
      `);
    }
  }

  return html`
    <div class="imsb-shape-builder imsb-inventory-shape-builder">
      <div>
        <strong>Inventory Shape</strong>
        <p class="imsb-muted">Click squares to choose which spaces exist in the shared inventory.</p>
      </div>
      <div class="imsb-inventory-shape-editor" style="--imsb-board-shape-columns: ${state.columns}; --imsb-board-shape-rows: ${state.rows};">
        ${rawHtml(buttons.join(""))}
      </div>
    </div>
  `;
}

function readCatalogForm(form) {
  const data = new FormData(form);
  const shapeColumns = clampInteger(data.get("shapeColumns"), 1, 1, MAX_ITEM_SIZE);
  const shapeRows = clampInteger(data.get("shapeRows"), 1, 1, MAX_ITEM_SIZE);
  const cells = normalizeCellList(parseCells(data.get("cells")), shapeColumns, shapeRows);

  return {
    id: data.get("id") || form.dataset.itemId || randomId(),
    name: data.get("name"),
    img: data.get("img"),
    value: data.get("value"),
    description: data.get("description"),
    category: data.get("category"),
    shapeColumns,
    shapeRows,
    cells: cells.length ? cells : [{ x: 0, y: 0 }],
    rotatable: data.get("rotatable") === "on"
  };
}

function refreshInventoryShapeEditor(form) {
  if (!form) return;

  const columnsInput = form.querySelector("input[name='columns']");
  const rowsInput = form.querySelector("input[name='rows']");
  const cellsInput = form.querySelector("input[name='cells']");
  const editor = form.querySelector(".imsb-inventory-shape-editor");
  const imageInput = form.querySelector("input[name='backgroundImage']");
  if (!columnsInput || !rowsInput || !cellsInput || !editor) return;

  const columns = clampInteger(columnsInput.value, DEFAULT_INVENTORY.columns, MIN_GRID_SIZE, MAX_GRID_SIZE);
  const rows = clampInteger(rowsInput.value, DEFAULT_INVENTORY.rows, MIN_GRID_SIZE, MAX_GRID_SIZE);
  const cells = normalizeInventoryCells(parseGridCells(cellsInput.value, columns, rows), columns, rows);

  columnsInput.value = columns;
  rowsInput.value = rows;
  cellsInput.value = JSON.stringify(cells);
  editor.style.setProperty("--imsb-board-shape-columns", columns);
  editor.style.setProperty("--imsb-board-shape-rows", rows);
  editor.replaceChildren();

  const activeCells = new Set(cells.map((cell) => `${cell.x},${cell.y}`));
  for (let y = 0; y < rows; y += 1) {
    for (let x = 0; x < columns; x += 1) {
      const button = document.createElement("button");
      button.type = "button";
      button.dataset.inventoryCell = "";
      button.dataset.x = x;
      button.dataset.y = y;
      button.title = "Toggle inventory cell";
      applyInventoryShapeEditorCellImage(button, imageInput?.value, x, y, columns, rows);
      button.classList.toggle("is-active", activeCells.has(`${x},${y}`));
      editor.append(button);
    }
  }
}

function toggleInventoryCell(form, x, y) {
  const cellsInput = form?.querySelector("input[name='cells']");
  const columnsInput = form?.querySelector("input[name='columns']");
  const rowsInput = form?.querySelector("input[name='rows']");
  if (!cellsInput || !columnsInput || !rowsInput) return;

  const columns = clampInteger(columnsInput.value, DEFAULT_INVENTORY.columns, MIN_GRID_SIZE, MAX_GRID_SIZE);
  const rows = clampInteger(rowsInput.value, DEFAULT_INVENTORY.rows, MIN_GRID_SIZE, MAX_GRID_SIZE);
  const cells = normalizeInventoryCells(parseGridCells(cellsInput.value, columns, rows), columns, rows);
  const key = `${x},${y}`;
  const exists = cells.some((cell) => `${cell.x},${cell.y}` === key);
  const nextCells = exists
    ? cells.filter((cell) => `${cell.x},${cell.y}` !== key)
    : [...cells, { x, y }];

  cellsInput.value = JSON.stringify(nextCells.length ? nextCells : [{ x, y }]);
  refreshInventoryShapeEditor(form);
}

function refreshShapeEditor(form) {
  if (!form) return;

  const columnsInput = form.querySelector("input[name='shapeColumns']");
  const rowsInput = form.querySelector("input[name='shapeRows']");
  const cellsInput = form.querySelector("input[name='cells']");
  const editor = form.querySelector(".imsb-shape-editor");
  const imageInput = form.querySelector("input[name='img']");
  if (!columnsInput || !rowsInput || !cellsInput || !editor) return;

  const columns = clampInteger(columnsInput.value, 1, 1, MAX_ITEM_SIZE);
  const rows = clampInteger(rowsInput.value, 1, 1, MAX_ITEM_SIZE);
  const cells = normalizeCellList(parseCells(cellsInput.value), columns, rows);
  const nextCells = cells.length ? cells : [{ x: 0, y: 0 }];

  columnsInput.value = columns;
  rowsInput.value = rows;
  cellsInput.value = JSON.stringify(nextCells);
  editor.style.setProperty("--imsb-shape-columns", columns);
  editor.style.setProperty("--imsb-shape-rows", rows);
  editor.replaceChildren();

  const selected = new Set(nextCells.map((cell) => `${cell.x},${cell.y}`));
  for (let y = 0; y < rows; y += 1) {
    for (let x = 0; x < columns; x += 1) {
      const button = document.createElement("button");
      button.type = "button";
      button.dataset.shapeCell = "";
      button.dataset.x = x;
      button.dataset.y = y;
      button.title = "Toggle footprint cell";
      applyShapeEditorCellImage(button, imageInput?.value, x, y, columns, rows);
      button.classList.toggle("is-active", selected.has(`${x},${y}`));
      editor.append(button);
    }
  }
}

function applyShapeEditorImages(form) {
  if (!form) return;

  const columns = clampInteger(form.querySelector("input[name='shapeColumns']")?.value, 1, 1, MAX_ITEM_SIZE);
  const rows = clampInteger(form.querySelector("input[name='shapeRows']")?.value, 1, 1, MAX_ITEM_SIZE);
  const img = form.querySelector("input[name='img']")?.value || DEFAULT_ICON;

  form.querySelectorAll("[data-shape-cell]").forEach((button) => {
    applyShapeEditorCellImage(
      button,
      img,
      Number(button.dataset.x),
      Number(button.dataset.y),
      columns,
      rows
    );
  });
}

function applyInventoryShapeEditorImages(form) {
  if (!form) return;

  const columns = clampInteger(
    form.querySelector("input[name='columns']")?.value,
    DEFAULT_INVENTORY.columns,
    MIN_GRID_SIZE,
    MAX_GRID_SIZE
  );
  const rows = clampInteger(
    form.querySelector("input[name='rows']")?.value,
    DEFAULT_INVENTORY.rows,
    MIN_GRID_SIZE,
    MAX_GRID_SIZE
  );
  const img = form.querySelector("input[name='backgroundImage']")?.value || "";

  form.querySelectorAll("[data-inventory-cell]").forEach((button) => {
    applyInventoryShapeEditorCellImage(
      button,
      img,
      Number(button.dataset.x),
      Number(button.dataset.y),
      columns,
      rows
    );
  });
}

function toggleShapeCell(form, x, y) {
  const cellsInput = form?.querySelector("input[name='cells']");
  const columnsInput = form?.querySelector("input[name='shapeColumns']");
  const rowsInput = form?.querySelector("input[name='shapeRows']");
  if (!cellsInput || !columnsInput || !rowsInput) return;

  const columns = clampInteger(columnsInput.value, 1, 1, MAX_ITEM_SIZE);
  const rows = clampInteger(rowsInput.value, 1, 1, MAX_ITEM_SIZE);
  const cells = normalizeCellList(parseCells(cellsInput.value), columns, rows);
  const key = `${x},${y}`;
  const exists = cells.some((cell) => `${cell.x},${cell.y}` === key);
  const nextCells = exists
    ? cells.filter((cell) => `${cell.x},${cell.y}` !== key)
    : [...cells, { x, y }];

  cellsInput.value = JSON.stringify(nextCells.length ? nextCells : [{ x, y }]);
  refreshShapeEditor(form);
}

function applyShapeEditorCellImage(button, img, x, y, columns, rows) {
  button.style.backgroundImage = cssUrl(img);
  button.style.backgroundSize = `${columns * SHAPE_EDITOR_CELL_SIZE}px ${rows * SHAPE_EDITOR_CELL_SIZE}px`;
  button.style.backgroundPosition = `${-x * SHAPE_EDITOR_CELL_SIZE}px ${-y * SHAPE_EDITOR_CELL_SIZE}px`;
}

function applyInventoryShapeEditorCellImage(button, img, x, y, columns, rows) {
  button.style.backgroundImage = img ? cssUrl(img) : "none";
  button.style.backgroundSize = `${columns * INVENTORY_SHAPE_EDITOR_CELL_SIZE}px ${rows * INVENTORY_SHAPE_EDITOR_CELL_SIZE}px`;
  button.style.backgroundPosition = `${-x * INVENTORY_SHAPE_EDITOR_CELL_SIZE}px ${-y * INVENTORY_SHAPE_EDITOR_CELL_SIZE}px`;
}
