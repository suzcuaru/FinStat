import { Category, Account, Transaction } from './types';

export const DEFAULT_CATEGORIES: Category[] = [
  // Expense categories
  { id: 'cat-food', name: 'Продукты', type: 'expense', icon: 'ShoppingCart', color: '#10b981' },
  { id: 'cat-transport', name: 'Транспорт', type: 'expense', icon: 'Car', color: '#3b82f6' },
  { id: 'cat-housing', name: 'Жильё и ЖКХ', type: 'expense', icon: 'Home', color: '#f59e0b' },
  { id: 'cat-entertainment', name: 'Развлечения', type: 'expense', icon: 'Gamepad2', color: '#8b5cf6' },
  { id: 'cat-health', name: 'Здоровье', type: 'expense', icon: 'Heart', color: '#ef4444' },
  { id: 'cat-clothing', name: 'Одежда', type: 'expense', icon: 'Shirt', color: '#ec4899' },
  { id: 'cat-education', name: 'Образование', type: 'expense', icon: 'GraduationCap', color: '#06b6d4' },
  { id: 'cat-cafe', name: 'Кафе и рестораны', type: 'expense', icon: 'Coffee', color: '#f97316' },
  { id: 'cat-subscriptions', name: 'Подписки', type: 'expense', icon: 'CreditCard', color: '#6366f1' },
  { id: 'cat-other-exp', name: 'Прочие расходы', type: 'expense', icon: 'MoreHorizontal', color: '#64748b' },
  
  // Income categories
  { id: 'cat-salary', name: 'Зарплата', type: 'income', icon: 'Briefcase', color: '#10b981' },
  { id: 'cat-freelance', name: 'Фриланс', type: 'income', icon: 'Laptop', color: '#3b82f6' },
  { id: 'cat-investments', name: 'Инвестиции', type: 'income', icon: 'TrendingUp', color: '#f59e0b' },
  { id: 'cat-gifts', name: 'Подарки', type: 'income', icon: 'Gift', color: '#8b5cf6' },
  { id: 'cat-other-inc', name: 'Прочие доходы', type: 'income', icon: 'MoreHorizontal', color: '#64748b' },
];

export const ACCOUNT_COLORS = [
  '#10b981', '#3b82f6', '#f59e0b', '#8b5cf6', '#ef4444',
  '#ec4899', '#06b6d4', '#f97316', '#6366f1', '#64748b',
];

export const DEFAULT_ACCOUNTS: Account[] = [
  {
    id: 'acc-main',
    name: 'Основной счёт',
    type: 'bank',
    balance: 245600,
    currency: 'RUB',
    color: '#3b82f6',
    excludeFromBalance: false,
    createdAt: '2024-01-01T00:00:00.000Z',
  },
  {
    id: 'acc-cash',
    name: 'Наличные',
    type: 'cash',
    balance: 15200,
    currency: 'RUB',
    color: '#10b981',
    excludeFromBalance: false,
    createdAt: '2024-01-01T00:00:00.000Z',
  },
  {
    id: 'acc-savings',
    name: 'Накопления',
    type: 'savings',
    balance: 580000,
    currency: 'RUB',
    color: '#f59e0b',
    excludeFromBalance: false,
    createdAt: '2024-03-15T00:00:00.000Z',
  },
  {
    id: 'acc-invest',
    name: 'Инвестиции',
    type: 'investment',
    balance: 320000,
    currency: 'RUB',
    color: '#8b5cf6',
    excludeFromBalance: false,
    createdAt: '2024-06-01T00:00:00.000Z',
  },
];

/**
 * Id mapping hooks: demo data is written with the historical demo ids ("acc-main",
 * "cat-food"); the seeder substitutes the generating user's real ids through these.
 */
export interface DemoIdMapping {
  categoryId?: (defaultId: string) => string;
  accountId?: (defaultId: string) => string;
}

export function generateMockTransactions(idMapping: DemoIdMapping = {}): Transaction[] {
  const mapCategory = idMapping.categoryId ?? ((id: string) => id);
  const mapAccount = idMapping.accountId ?? ((id: string) => id);
  const now = new Date();
  const transactions: Transaction[] = [];
  
  const expenseTemplates = [
    { categoryId: 'cat-food', description: 'Продукты из Перекрёстка', minAmount: 1500, maxAmount: 5500 },
    { categoryId: 'cat-food', description: 'Пятёрочка — еженед.', minAmount: 2000, maxAmount: 4500 },
    { categoryId: 'cat-transport', description: 'Яндекс Такси', minAmount: 300, maxAmount: 1200 },
    { categoryId: 'cat-transport', description: 'Метро — пополнение', minAmount: 2000, maxAmount: 2600 },
    { categoryId: 'cat-housing', description: 'Квартира — аренда', minAmount: 45000, maxAmount: 45000 },
    { categoryId: 'cat-housing', description: 'ЖКХ', minAmount: 4500, maxAmount: 7200 },
    { categoryId: 'cat-entertainment', description: 'Кинотеатр', minAmount: 800, maxAmount: 2000 },
    { categoryId: 'cat-entertainment', description: 'Steam — игры', minAmount: 500, maxAmount: 3000 },
    { categoryId: 'cat-health', description: 'Аптека', minAmount: 500, maxAmount: 3500 },
    { categoryId: 'cat-cafe', description: 'Обед в кафе', minAmount: 600, maxAmount: 1800 },
    { categoryId: 'cat-cafe', description: 'Доставка еды', minAmount: 800, maxAmount: 2500 },
    { categoryId: 'cat-clothing', description: 'Wildberries', minAmount: 1500, maxAmount: 8000 },
    { categoryId: 'cat-subscriptions', description: 'Яндекс Плюс', minAmount: 299, maxAmount: 299 },
    { categoryId: 'cat-subscriptions', description: 'Spotify', minAmount: 199, maxAmount: 199 },
    { categoryId: 'cat-education', description: 'Курсы программирования', minAmount: 5000, maxAmount: 15000 },
    { categoryId: 'cat-other-exp', description: 'Разные мелочи', minAmount: 200, maxAmount: 1500 },
  ];

  const incomeTemplates = [
    { categoryId: 'cat-salary', description: 'Зарплата', minAmount: 180000, maxAmount: 180000 },
    { categoryId: 'cat-freelance', description: 'Фриланс-проект', minAmount: 15000, maxAmount: 65000 },
    { categoryId: 'cat-investments', description: 'Дивиденды', minAmount: 5000, maxAmount: 25000 },
  ];

  let idCounter = 1;
  const genId = () => `txn-${String(idCounter++).padStart(4, '0')}`;

  // Generate 6 months of data
  for (let monthOffset = 5; monthOffset >= 0; monthOffset--) {
    const monthDate = new Date(now.getFullYear(), now.getMonth() - monthOffset, 1);
    
    // Income: salary at start of month, maybe freelance mid-month
    const salaryDay = new Date(monthDate.getFullYear(), monthDate.getMonth(), 5);
    transactions.push({
      id: genId(),
      type: 'income',
      amount: incomeTemplates[0].minAmount,
      description: incomeTemplates[0].description,
      categoryId: incomeTemplates[0].categoryId,
      accountId: 'acc-main',
      date: salaryDay.toISOString(),
      createdAt: salaryDay.toISOString(),
    });

    // Random freelance income
    if (Math.random() > 0.3) {
      const freelanceDay = new Date(monthDate.getFullYear(), monthDate.getMonth(), 10 + Math.floor(Math.random() * 15));
      const template = incomeTemplates[1];
      transactions.push({
        id: genId(),
        type: 'income',
        amount: Math.round(template.minAmount + Math.random() * (template.maxAmount - template.minAmount)),
        description: template.description,
        categoryId: template.categoryId,
        accountId: 'acc-main',
        date: freelanceDay.toISOString(),
        createdAt: freelanceDay.toISOString(),
      });
    }

    // Random investment income
    if (Math.random() > 0.5) {
      const investDay = new Date(monthDate.getFullYear(), monthDate.getMonth(), 20 + Math.floor(Math.random() * 8));
      const template = incomeTemplates[2];
      transactions.push({
        id: genId(),
        type: 'income',
        amount: Math.round(template.minAmount + Math.random() * (template.maxAmount - template.minAmount)),
        description: template.description,
        categoryId: template.categoryId,
        accountId: 'acc-invest',
        date: investDay.toISOString(),
        createdAt: investDay.toISOString(),
      });
    }

    // Expenses: 10-18 per month
    const expenseCount = 10 + Math.floor(Math.random() * 9);
    for (let i = 0; i < expenseCount; i++) {
      const template = expenseTemplates[Math.floor(Math.random() * expenseTemplates.length)];
      const day = 1 + Math.floor(Math.random() * 27);
      const expDay = new Date(monthDate.getFullYear(), monthDate.getMonth(), day);
      const amount = Math.round(template.minAmount + Math.random() * (template.maxAmount - template.minAmount));
      
      transactions.push({
        id: genId(),
        type: 'expense',
        amount,
        description: template.description,
        categoryId: template.categoryId,
        accountId: Math.random() > 0.3 ? 'acc-main' : 'acc-cash',
        date: expDay.toISOString(),
        createdAt: expDay.toISOString(),
      });
    }
  }

  // Substitute the caller's real ids for the historical demo ids
  return transactions
    .map((txn) => ({
      ...txn,
      categoryId: mapCategory(txn.categoryId),
      accountId: mapAccount(txn.accountId),
      toAccountId: txn.toAccountId ? mapAccount(txn.toAccountId) : undefined,
    }))
    .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
}
