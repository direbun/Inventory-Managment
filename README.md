# Inventory Management System - Base

A system-agnostic group inventory module for Foundry Virtual Tabletop V13.

It provides Resident Evil-style shaped item storage, multiple inventory tabs, custom inventory artwork, GM loot preparation, item rotation, locking, and player item movement.

## Features

- Multiple named inventories in one shared window.
- A different grid size, shape, and background image for every inventory.
- Background artwork displayed beneath shaded inventory cells.
- Custom non-rectangular item footprints.
- Rotatable and lockable placed items.
- GM-managed loot catalog with categories.
- Drag-and-drop item positioning for players.
- Configurable client shortcut for opening the inventory.
- System-agnostic operation.

## Installation

### Foundry manifest

Paste this URL into Foundry's **Install Module** dialog:

```text
https://raw.githubusercontent.com/direbun/Inventory-Managment/main/module.json
```

### Manual installation

1. Download `inventory-managment-system-base.zip` from the latest GitHub release.
2. Extract it into:

   ```text
   {Foundry User Data}/Data/modules/inventory-managment-system-base
   ```

3. Restart Foundry VTT.
4. Enable **Inventory Management System - Base** in the world's module settings.

## Using the module

### Opening the inventory

The default shortcut is `Shift+I`. Each user can change it under:

**Game Settings → Configure Settings → Module Settings → Open Inventory Shortcut**

Examples include `Shift+I`, `Control+I`, and `Alt+B`.

### GM preparation

Open **Group Inventory Prep** from the module settings.

The Setup tab contains:

- A scrollable inventory list on the left.
- The selected inventory editor on the right.
- Controls for its name, rows, columns, background image, and usable grid shape.

Use **+** in the inventory list to create additional inventories. Loot catalog items are placed into whichever inventory is currently selected.

### Inventory controls

- Drag an item to reposition it.
- Drag an unlocked item onto another inventory tab to send it there. The item is automatically placed in the first space where it fits.
- Alternatively, right-click an item and choose **Send to** followed by the destination inventory.
- Press `R` while hovering or dragging to rotate a rotatable item.
- Right-click an item to remove it.
- GMs can press the configured lock key while hovering an item to lock or unlock it.
- Select inventory tabs at the top of the shared inventory window to switch inventories.

## Compatibility

- Foundry Virtual Tabletop V13
- No game-system dependency

## Issues and suggestions

Report problems or request features through the [GitHub issue tracker](https://github.com/direbun/Inventory-Managment/issues).

## License

Released under the [MIT License](LICENSE).
