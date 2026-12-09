import { recipes } from './catalog.js';

export const emptyState = () => ({ version: 1, selection: {}, shopping: {}, favorites: [] });
export const missingFor = (recipe, selection) => recipe.ingredients.filter(id => !selection[id]);
export function getMatches(selection, quick = false, catalog = recipes) {
  const matches = catalog.filter(r => !quick || r.minutes <= 15).map((recipe, index) => ({
    recipe, index, missing: missingFor(recipe, selection),
    priority: recipe.ingredients.filter(id => selection[id] === 'today').length,
  }));
  return {
    available: matches.filter(m => m.missing.length === 0).sort((a, b) => b.priority - a.priority || a.index - b.index),
    almostAvailable: matches.filter(m => m.missing.length === 1),
  };
}
export function changeSelection(state, id, status) {
  const selection = { ...state.selection };
  if (status) selection[id] = status;
  else delete selection[id];
  return { ...state, selection };
}
export function addMissing(state, recipe) {
  const shopping = { ...state.shopping };
  for (const id of missingFor(recipe, state.selection)) {
    if (!shopping[id]) shopping[id] = { purchased: false };
  }
  return { ...state, shopping };
}
export function setPurchased(state, id, purchased) {
  if (!state.shopping[id]) return state;
  return { ...state, shopping: { ...state.shopping, [id]: { purchased } } };
}
export function removeShopping(state, id) {
  const shopping = { ...state.shopping }; delete shopping[id];
  return { ...state, shopping };
}
export function transferPurchased(state) {
  const shopping = { ...state.shopping }, selection = { ...state.selection };
  for (const [id, item] of Object.entries(shopping)) {
    if (!item.purchased) continue;
    if (!selection[id]) selection[id] = 'available';
    delete shopping[id];
  }
  return { ...state, shopping, selection };
}
export function toggleFavorite(state, id) {
  return { ...state, favorites: state.favorites.includes(id)
    ? state.favorites.filter(value => value !== id) : [...state.favorites, id] };
}
