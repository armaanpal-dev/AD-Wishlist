import sys
with open('d:\\sahjad\\wishlist-growth-1\\extensions\\theme-extension\\assets\\wishlist.js', 'r', encoding='utf-8') as f:
    lines = f.readlines()

new_lines = lines[:283]
new_lines.append('      wishlist = wishlist.filter((id) => id !== variantId);\n')
new_lines.append('      localStorage.setItem(WISHLIST_KEY, JSON.stringify(wishlist));\n')
new_lines.append('      window.dispatchEvent(new CustomEvent("wishlist:changed"));\n')
new_lines.append('\n')
new_lines.append('      fetchWishlist(); // Re-render\n')
new_lines.append('    } catch (err) {\n')
new_lines.append('      console.error("Remove Error:", err);\n')
new_lines.append('      if (itemEl) itemEl.style.opacity = "1";\n')
new_lines.append('    }\n')
new_lines.append('  };\n')
new_lines.append('\n')

for i, line in enumerate(lines):
    if 'window.toggleCart = async' in line and i > 400:
        new_lines.extend(lines[i:])
        break

with open('d:\\sahjad\\wishlist-growth-1\\extensions\\theme-extension\\assets\\wishlist.js', 'w', encoding='utf-8') as f:
    f.writelines(new_lines)
print('Fixed wishlist.js!')
