import { test as base, expect } from '@playwright/test';

const test = base.extend({
  guestGuard: [async ({ context, page, baseURL }, use) => {
    const unexpected = [], errors = [];
    await context.route('**/*', async route => {
      if (new URL(route.request().url()).origin !== new URL(baseURL).origin) {
        unexpected.push('Unexpected request outside the published site');
        await route.abort();
      } else await route.continue();
    });
    page.on('pageerror', () => errors.push('Uncaught browser error'));
    await use();
    expect(unexpected, 'Guest made no backend requests').toEqual([]);
    expect(errors, 'No uncaught browser errors').toEqual([]);
  }, { auto: true }],
});

const nav = page => page.getByRole('navigation', { name: 'Разделы' });
const go = (page, name) => nav(page).getByRole('button', { name }).click();
const product = (page, name) => page.getByRole('checkbox', { name, exact: true });
const card = (page, name) => page.getByRole('article').filter({ has: page.getByRole('heading', { name, exact: true }) });
const group = (page, name) => page.locator('section').filter({ has: page.getByRole('heading', { name, exact: true }) });
const addMissing = page => page.getByRole('button', { name: 'Добавить недостающее в покупки', exact: true });

test.beforeEach(async ({ page }) => {
  await page.goto(`./?smoke=${process.env.SMOKE_EXPECTED_SHA}`);
  await expect(page.getByRole('heading', { name: 'Мои продукты', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Войти', exact: true })).toBeEnabled();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Показать блюда' })).toBeDisabled();
});

test.afterEach(async ({ page }) => {
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('Рецепт → покупки → перенос сохраняет today, остальные покупки и выбор после reload', async ({ page }) => {
  await test.step('Яйца today и хлеб дают омлет с одним недостающим сыром', async () => {
    await product(page, 'Хлеб').check();
    await product(page, 'Яйца').check();
    await product(page, 'Яйца — Использовать сегодня').check();
    await page.getByRole('button', { name: 'Показать блюда' }).click();
    await expect(group(page, 'Не хватает одного продукта').getByRole('heading', { name: 'Омлет с сыром', exact: true })).toBeVisible();
    await expect(card(page, 'Омлет с сыром')).toContainText('Не хватает: сыр');
    await card(page, 'Омлет с сыром').getByRole('button', { name: 'Как приготовить' }).click();
    await expect(page.getByRole('heading', { name: 'Омлет с сыром', exact: true })).toBeVisible();
    await expect(page.getByText('10 мин всего · 1 порция', { exact: true })).toBeVisible();
    const ingredients = group(page, 'Ингредиенты');
    await expect(ingredients.getByRole('listitem').filter({ hasText: 'Яйца — 2 шт.' })).toContainText('использовать сегодня');
    await expect(ingredients.getByRole('listitem').filter({ hasText: 'Сыр — 40 г' })).toContainText('не хватает');
    await expect(group(page, 'Шаги приготовления').getByRole('listitem')).toHaveCount(3);
    const image = page.getByRole('img');
    await image.scrollIntoViewIfNeeded();
    await expect(image).toBeVisible();
    await expect.poll(() => image.evaluate(img => img.complete && img.naturalWidth > 0), { message: 'Recipe image loaded' }).toBe(true);
  });
  await test.step('Добавление сыра блокирует повтор; помидоры остаются отдельной покупкой', async () => {
    await page.getByRole('button', { name: 'В избранное: Омлет с сыром', exact: true }).click();
    await addMissing(page).click();
    await expect(addMissing(page)).toBeDisabled();
    await expect(page.getByText('Всё недостающее уже в покупках.', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Назад', exact: true }).click();
    await card(page, 'Яичница с помидорами').getByRole('button', { name: 'Как приготовить' }).click();
    await addMissing(page).click();
    await go(page, 'Покупки (2)');
    await expect(page.locator('.shopping-list > li')).toHaveCount(2);
    await expect(product(page, 'Сыр — Куплено')).not.toBeChecked();
    await expect(page.getByRole('button', { name: 'Перенести купленное в продукты' })).toBeDisabled();
    await product(page, 'Сыр — Куплено').check();
    // Purchasing alone must not make cheese available.
    await go(page, 'Мои продукты');
    await expect(product(page, 'Сыр')).not.toBeChecked();
    await go(page, 'Покупки (2)');
    await expect(product(page, 'Сыр — Куплено')).toBeChecked();
    await page.getByRole('button', { name: 'Перенести купленное в продукты' }).click();
    await expect(product(page, 'Сыр — Куплено')).toHaveCount(0);
    await expect(product(page, 'Помидоры — Куплено')).not.toBeChecked();
    await expect(page.locator('.shopping-list > li')).toHaveCount(1);
    await expect(page.getByRole('button', { name: 'Перенести купленное в продукты' })).toBeDisabled();
  });
  await test.step('Омлет доступен, повторное добавление невозможно, reload сохраняет все списки', async () => {
    await go(page, 'Блюда');
    await expect(group(page, 'Можно приготовить').getByRole('heading', { name: 'Омлет с сыром', exact: true })).toBeVisible();
    await card(page, 'Омлет с сыром').getByRole('button', { name: 'Как приготовить' }).click();
    await expect(addMissing(page)).toBeDisabled();
    await expect(page.getByText('Все продукты отмечены в наличии.', { exact: true })).toBeVisible();
    // The optimistic UI precedes the asynchronous Web Lock + storage write.
    await expect(page.locator('fieldset.screen')).toBeEnabled();
    await expect(page.getByText('Изменения сохранены.', { exact: true })).toBeVisible();
    await page.reload();
    await expect(product(page, 'Яйца — Использовать сегодня')).toBeChecked();
    await expect(product(page, 'Хлеб')).toBeChecked();
    await expect(product(page, 'Сыр')).toBeChecked();
    await expect(product(page, 'Помидоры')).not.toBeChecked();
    await go(page, 'Покупки (1)');
    await expect(product(page, 'Помидоры — Куплено')).not.toBeChecked();
    await go(page, 'Избранное (1)');
    await expect(card(page, 'Омлет с сыром')).toBeVisible();
  });
});

test('Порядок блюд учитывает today; фильтр включает ровно 15 и исключает 20–35 минут', async ({ page }) => {
  await test.step('При равенстве тост первый, после today омлет первый', async () => {
    for (const name of ['Хлеб', 'Сыр', 'Яйца']) await product(page, name).check();
    await go(page, 'Блюда');
    await expect(group(page, 'Можно приготовить').getByRole('heading', { level: 4 })).toHaveText(['Сырный тост', 'Омлет с сыром']);
    await go(page, 'Мои продукты');
    await product(page, 'Яйца — Использовать сегодня').check();
    await go(page, 'Блюда');
    await expect(group(page, 'Можно приготовить').getByRole('heading', { level: 4 })).toHaveText(['Омлет с сыром', 'Сырный тост']);
  });
  await test.step('Все 12 блюд; быстрый фильтр оставляет точный набор из 8', async () => {
    await go(page, 'Мои продукты');
    // Native labels without priority controls: all 15 catalogue products via their stable IDs.
    for (const id of ['bread', 'cheese', 'eggs', 'tomatoes', 'onion', 'cucumber', 'pasta', 'rice', 'beans', 'tuna', 'yogurt', 'potatoes', 'oil', 'spinach', 'lemon']) {
      await page.locator(`#${id}`).check();
    }
    await go(page, 'Блюда');
    await expect(page.getByRole('article')).toHaveCount(12);
    await product(page, 'До 15 минут').check();
    await expect(page.getByRole('article')).toHaveCount(8);
    await expect(group(page, 'Можно приготовить').getByRole('heading', { level: 4 })).toHaveText([
      'Омлет с сыром', 'Яичница с помидорами', 'Омлет с помидорами и луком', 'Омлет со шпинатом и сыром',
      'Сырный тост', 'Салат из помидоров и огурцов с йогуртом', 'Салат из фасоли, помидоров и лука', 'Тост с тунцом и огурцом',
    ]);
    await expect(group(page, 'Не хватает одного продукта').getByRole('article')).toHaveCount(0);
    await product(page, 'До 15 минут').uncheck();
    await expect(page.getByRole('article')).toHaveCount(12);
  });
});

test('Избранное работает при пустом запасе; удаление продукта снимает today', async ({ page }) => {
  await test.step('Пустые покупки и избранное доступны, блюда заблокированы', async () => {
    await expect(nav(page).getByRole('button', { name: 'Блюда', exact: true })).toBeDisabled();
    await go(page, 'Покупки (0)');
    await expect(page.getByText('Список покупок пуст. Добавьте недостающие продукты из рецепта.')).toBeVisible();
    await go(page, 'Избранное (0)');
    await expect(page.getByText('Пока нет избранных рецептов. Добавьте понравившееся блюдо из подборки.')).toBeVisible();
  });
  await test.step('Сохраняем омлет и удаляем последний продукт, затем проверяем reload', async () => {
    await go(page, 'Мои продукты');
    await product(page, 'Яйца').check();
    await product(page, 'Яйца — Использовать сегодня').check();
    await go(page, 'Блюда');
    await card(page, 'Омлет с сыром').getByRole('button', { name: 'В избранное: Омлет с сыром', exact: true }).click();
    await go(page, 'Мои продукты');
    await product(page, 'Яйца').uncheck();
    await expect(product(page, 'Яйца — Использовать сегодня')).toHaveCount(0);
    await expect(page.locator('fieldset.screen')).toBeEnabled();
    await expect(page.getByText('Изменения сохранены.', { exact: true })).toBeVisible();
    await page.reload();
    await expect(product(page, 'Яйца')).not.toBeChecked();
    await expect(page.getByRole('button', { name: 'Показать блюда' })).toBeDisabled();
    await go(page, 'Избранное (1)');
    await expect(card(page, 'Омлет с сыром')).toContainText('Не хватает: яйца, сыр');
    await card(page, 'Омлет с сыром').getByRole('button', { name: 'Как приготовить' }).click();
    await addMissing(page).click();
    await expect(addMissing(page)).toBeDisabled();
    await go(page, 'Покупки (2)');
    await expect(product(page, 'Яйца — Куплено')).not.toBeChecked();
    await expect(product(page, 'Сыр — Куплено')).not.toBeChecked();
    await go(page, 'Мои продукты');
    await product(page, 'Яйца').check();
    await expect(product(page, 'Яйца — Использовать сегодня')).not.toBeChecked();
  });
});
