import React, { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { createRoot } from 'react-dom/client';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { products, recipes } from './catalog.js';
import { addMissing, changeSelection, getMatches, missingFor, removeShopping, setPurchased, toggleFavorite, transferPurchased } from './model.js';
import { createProfileStore, profileLabel } from './profileStore.js';
import { MockLogin, MockSessionWarning } from './MockLogin.jsx';
import './style.css';

function Photo({ recipe }) {
  const [failed, setFailed] = useState(false);
  return <figure className="recipe-figure">{failed
    ? <p className="photo-fallback hint">Иллюстрация блюда недоступна</p>
    : <img className="recipe-photo" src={recipe.image} alt={recipe.photo.alt} width={recipe.photo.width} height={recipe.photo.height} loading="lazy" onError={() => setFailed(true)} />}
  </figure>;
}
function FavoriteButton({ recipe, state, update }) {
  const selected = state.favorites.includes(recipe.id);
  return <Button variant="secondary" aria-pressed={selected}
    aria-label={`${selected ? 'Убрать из избранного' : 'В избранное'}: ${recipe.name}`}
    onClick={() => update(s => toggleFavorite(s, recipe.id))}>{selected ? 'В избранном' : 'В избранное'}</Button>;
}
function Ingredients({ recipe, selection, amounts = false }) {
  return <ul>{recipe.ingredients.map(id => <li key={id}>
    {products[id]}{amounts && ` — ${recipe.amounts[id]}`}
    {selection[id] === 'today' && <> <Badge variant="secondary">использовать сегодня</Badge></>}
    {!selection[id] && amounts && <> <Badge variant="outline">не хватает</Badge></>}
  </li>)}</ul>;
}
function DishCard({ recipe, state, update, onOpen, level = 4 }) {
  const Heading = `h${level}`, missing = missingFor(recipe, state.selection);
  return <article className="dish-card" data-recipe-id={recipe.id}><Card>
    <Photo recipe={recipe} />
    <div className="dish-body"><Heading>{recipe.name}</Heading>
    <p className="hint">{recipe.minutes} мин · {recipe.servings === 1 ? '1 порция' : `${recipe.servings} порции`}</p>
    <Ingredients recipe={recipe} selection={state.selection} />
    {missing.length > 0 && <p><Badge variant="outline">Не хватает: {missing.map(id => products[id].toLowerCase()).join(', ')}</Badge></p>}
    <div className="actions"><Button variant="outline" onClick={() => onOpen(recipe.id)}>Как приготовить</Button>
      <FavoriteButton recipe={recipe} state={state} update={update} /></div></div>
  </Card></article>;
}
function ProductScreen({ state, update, navigate }) {
  const hasProducts = Object.keys(state.selection).length > 0;
  return <><h2 tabIndex="-1">Мои продукты</h2>
    <p className="hint">{hasProducts ? 'Отметьте продукты, которые есть дома.' : 'Отметьте хотя бы один продукт, чтобы увидеть блюда.'}</p>
    <ul className="product-list">{Object.entries(products).map(([id, name]) => <li key={id} className={state.selection[id] === 'today' ? 'is-selected is-today' : state.selection[id] ? 'is-selected' : undefined}>
      <Label htmlFor={id}><Checkbox id={id} checked={Boolean(state.selection[id])}
        onCheckedChange={checked => update(s => changeSelection(s, id, checked ? 'available' : undefined))} />{name}</Label>
      {state.selection[id] && <Label htmlFor={`${id}-today`} className="priority"><Checkbox id={`${id}-today`}
        aria-label={`${name} — Использовать сегодня`} checked={state.selection[id] === 'today'}
        onCheckedChange={checked => update(s => changeSelection(s, id, checked ? 'today' : 'available'))} />Использовать сегодня</Label>}
    </li>)}</ul>
    <Button disabled={!hasProducts} onClick={() => navigate('results')}>Показать блюда</Button>
  </>;
}
function ResultsScreen({ state, update, quick, setQuick, onOpen, navigate }) {
  const { available, almostAvailable } = getMatches(state.selection, quick);
  return <><Button variant="secondary" onClick={() => navigate('products')}>Назад</Button><div className="results-heading"><h2 tabIndex="-1">Блюда</h2>
    <Label className="filter" htmlFor="quick"><Checkbox id="quick" checked={quick} onCheckedChange={value => setQuick(Boolean(value))} />До 15 минут</Label></div>
    {available.length === 0 && almostAvailable.length === 0 ? <div className="empty">
      <p className="hint">{quick ? 'Нет подходящих блюд до 15 минут. Выключите фильтр или отметьте ещё продукты.' : 'Отметьте ещё продукты'}</p>
      {quick && <Button variant="secondary" onClick={() => setQuick(false)}>Выключить фильтр</Button>}
    </div> : <>{[
      ['Можно приготовить', available, 'Пока нет блюд, для которых есть все продукты'],
      ['Не хватает одного продукта', almostAvailable, 'Пока нет блюд, которым не хватает ровно одного продукта'],
    ].map(([title, dishes, empty]) => <section key={title}><h3>{title}</h3>
      {!dishes.length && <p className="hint empty">{empty}{quick ? ' с учётом фильтра «До 15 минут».' : ''}</p>}
      <div className="dish-grid">{dishes.map(({ recipe }) => <DishCard key={recipe.id} recipe={recipe} state={state} update={update} onOpen={onOpen} />)}</div>
    </section>)}</>}
  </>;
}
function RecipeScreen({ recipe, state, update, onBack, announce }) {
  const missing = missingFor(recipe, state.selection);
  const additions = missing.filter(id => !state.shopping[id]);
  function add() {
    update(s => addMissing(s, recipe));
    announce(additions.length ? `Добавлено в покупки: ${additions.length}.` : 'Всё недостающее уже в покупках.');
  }
  return <><Button variant="secondary" onClick={onBack}>Назад</Button>
    <div className="recipe-intro"><div className="recipe-summary"><h2 tabIndex="-1">{recipe.name}</h2>
    <p className="recipe-meta">{recipe.minutes} мин всего · {recipe.servings === 1 ? '1 порция' : `${recipe.servings} порции`}</p>
    <p className="hint">Подготовка — {recipe.preparationMinutes} мин, приготовление — {recipe.cookingMinutes} мин. Время ориентировочное.</p>
    <div className="actions"><FavoriteButton recipe={recipe} state={state} update={update} /></div>
    </div><Photo recipe={recipe} /></div>
    <div className="recipe-details"><div><section><h3>Ингредиенты</h3><Ingredients recipe={recipe} selection={state.selection} amounts />
      <p className="hint recipe-note">Количества указаны для рецепта. Наличие отмечается без учёта количества запаса.</p>
      <Button variant="outline" disabled={!missing.length || !additions.length} onClick={add}>Добавить недостающее в покупки</Button>
      {!missing.length ? <p className="hint">Все продукты отмечены в наличии.</p>
        : !additions.length && <p className="hint">Всё недостающее уже в покупках.</p>}
    </section>
    <section><h3>Что понадобится</h3><p>{recipe.equipment}</p></section>
    </div><section className="recipe-steps"><h3>Шаги приготовления</h3><ol>{recipe.steps.map(step => <li key={step}>{step}</li>)}</ol></section></div>
  </>;
}
function ShoppingScreen({ state, update, navigate, announce }) {
  const entries = Object.entries(state.shopping), purchased = entries.filter(([, item]) => item.purchased).length;
  function transfer() {
    update(transferPurchased);
    announce(`Перенесено в продукты: ${purchased}. Подборка обновлена.`);
  }
  return <><h2 tabIndex="-1">Покупки</h2><p className="hint">Отметьте купленное, затем перенесите в «Мои продукты».</p>
    {!entries.length ? <p className="empty hint">Список покупок пуст. Добавьте недостающие продукты из рецепта.</p>
      : <ul className="shopping-list">{entries.map(([id, item]) => <li key={id}>
        <div><Label htmlFor={`buy-${id}`}><Checkbox id={`buy-${id}`} checked={item.purchased}
          aria-label={`${products[id]} — Куплено`} onCheckedChange={checked => update(s => setPurchased(s, id, Boolean(checked)))} />
          <span>{products[id]}{item.purchased && <span className="hint"> — куплено</span>}</span></Label>
          {state.selection[id] && <p className="hint">Уже есть дома</p>}
        </div><Button variant="secondary" aria-label={`Удалить из покупок: ${products[id]}`} onClick={() => update(s => removeShopping(s, id))}>Удалить</Button>
      </li>)}</ul>}
    <div className="actions"><Button disabled={!purchased} onClick={transfer}>Перенести купленное в продукты</Button>
      <Button variant="outline" disabled={!Object.keys(state.selection).length} onClick={() => navigate('results')}>Посмотреть блюда</Button></div>
    {entries.length > 0 && !purchased && <p className="hint">Для переноса отметьте хотя бы одну покупку.</p>}
  </>;
}
function FavoritesScreen({ state, update, onOpen }) {
  const favorites = recipes.filter(recipe => state.favorites.includes(recipe.id));
  return <><h2 tabIndex="-1">Избранное</h2><p className="hint">Сохранённые рецепты видны независимо от наличия продуктов.</p>
    {!favorites.length ? <p className="empty hint">Пока нет избранных рецептов. Добавьте понравившееся блюдо из подборки.</p>
      : <div className="favorite-list dish-grid">{favorites.map(recipe => <DishCard key={recipe.id} recipe={recipe} state={state} update={update} onOpen={onOpen} level={3} />)}</div>}
  </>;
}
function App() {
  const [store] = useState(() => createProfileStore());
  const profile = useSyncExternalStore(store.subscribe, store.getSnapshot);
  const { state, issue, unsaved } = profile;
  const actions = store.actions();
  function resetScreen() { setPage('products'); setOpened(null); setQuick(false); setNotice(''); }
  const session = {
    signedIn: profile.profileId !== 'guest', issue: profile.sessionIssue,
    retryRead() { if (actions.retrySession()) resetScreen(); },
    remove() { if (!actions.switchTo('guest', Boolean(profile.sessionIssue))) return false; resetScreen(); return true; },
    signIn(id) { if (!actions.switchTo(id)) return false; resetScreen(); return true; },
  };
  const [loginOpen, setLoginOpen] = useState(false);
  const loginButton = useRef(null);
  function closeLogin(success) {
    setLoginOpen(false);
    if (success) setNotice('Демонстрационный вход выполнен.');
    requestAnimationFrame(() => loginButton.current?.focus());
  }
  const [notice, setNotice] = useState('');
  const [page, setPage] = useState('products'), [opened, setOpened] = useState(null), [quick, setQuick] = useState(false);
  const content = useRef(null), mounted = useRef(false);
  useEffect(() => {
    if (mounted.current) content.current?.querySelector('h2')?.focus();
    mounted.current = true;
  }, [page, opened]);
  function update(transform) { actions.update(transform); setNotice(''); }
  function navigate(target) { setPage(target); setOpened(null); setNotice(''); }
  function recover(legacy = false) {
    if (actions.recover(legacy)) setNotice('Исходная запись сохранена в резервную копию. Данные сохранены.');
  }
  const retryRead = actions.retryRead;
  const recipe = recipes.find(r => r.id === opened);
  const open = id => { setOpened(id); setNotice(''); };
  return <main><header><h1>Успей съесть</h1>
    <div className="session-bar" hidden={loginOpen}>
      <p>{profileLabel(profile.profileId)}</p>
      <Button ref={loginButton} variant="outline" onClick={() => {
        if (session.signedIn) { if (session.remove()) setNotice('Демонстрационный вход завершён. Вы — гость.'); }
        else if (actions.prepareSwitch()) { setNotice(''); setLoginOpen(true); }
      }}>{session.signedIn ? 'Выйти' : 'Войти'}</Button>
    </div></header>
    <MockSessionWarning session={session} />
    {profile.transitionError && <aside className="storage-warning" role="alert"><p>{profile.transitionError}</p>
      {profile.pendingRecovery && <div className="actions"><Button variant="outline" onClick={() => actions.recoverTarget()}>Восстановить повреждённый профиль с резервной копией</Button>
        {profile.pendingRecovery === 'guest' && profile.pendingLegacy && <Button variant="outline" onClick={() => actions.recoverTarget(true)}>Восстановить гостя из прежнего выбора</Button>}</div>}
    </aside>}
    {loginOpen && <MockLogin session={session} onClose={closeLogin} />}
    <div hidden={loginOpen}>
    <nav aria-label="Разделы" className="navigation">{[
      ['products', 'Мои продукты'], ['results', 'Блюда'], ['shopping', `Покупки (${Object.keys(state.shopping).length})`], ['favorites', `Избранное (${state.favorites.length})`],
    ].map(([id, title]) => <Button key={id} variant={page === id ? 'default' : 'secondary'} aria-current={page === id ? 'page' : undefined}
      disabled={id === 'results' && !Object.keys(state.selection).length} onClick={() => navigate(id)}>{title}</Button>)}</nav>
    {issue?.kind === 'corrupt' && <aside className="storage-warning" role="alert"><p>Данные профиля «{profileLabel(profile.profileId)}» повреждены или имеют неподдерживаемый формат. Исходная запись не изменена. Можно собрать данные заново и сохранить с резервной копией.</p>
      <div className="actions">{issue.legacy && <Button variant="outline" onClick={() => recover(true)}>Восстановить прежний выбор</Button>}
        <Button variant="outline" onClick={() => recover(false)}>Сохранить текущие данные с резервной копией</Button></div>
    </aside>}
    {issue?.kind === 'read' && <aside className="storage-warning" role="alert"><p>Не удалось прочитать данные профиля «{profileLabel(profile.profileId)}». Изменение данных временно недоступно, чтобы не заменить прежний выбор. Повторите доступ.</p>
      <Button variant="outline" onClick={retryRead}>Повторить доступ</Button></aside>}
    {unsaved && <aside className="storage-warning" role="alert"><p>Изменения профиля «{profileLabel(profile.profileId)}» не сохранены. Они действуют только в текущем сеансе; после перезагрузки могут пропасть.</p>
      {!issue && <Button variant="outline" onClick={actions.save}>Повторить сохранение</Button>}
      {issue && <p>Сначала используйте действие восстановления выше. Если резервная копия не сохраняется, исходная запись остаётся нетронутой.</p>}
    </aside>}
    <p role="status" className="notice">{notice}</p>
    <fieldset ref={content} className={`screen screen-${recipe ? 'recipe' : page}`} disabled={issue?.kind === 'read'}>{recipe
      ? <RecipeScreen key={recipe.id} recipe={recipe} state={state} update={update} onBack={() => setOpened(null)} announce={setNotice} />
      : page === 'products' ? <ProductScreen state={state} update={update} navigate={navigate} />
      : page === 'results' ? <ResultsScreen state={state} update={update} quick={quick} setQuick={setQuick} onOpen={open} navigate={navigate} />
      : page === 'shopping' ? <ShoppingScreen state={state} update={update} navigate={navigate} announce={setNotice} />
      : <FavoritesScreen state={state} update={update} onOpen={open} />}</fieldset>
    </div>
  </main>;
}
createRoot(document.getElementById('root')).render(<App />);
