process.env.NODE_ENV = 'test';

jest.mock('@prisma/client', () => {
  const m = { pushSubscription: { findMany: jest.fn(), deleteMany: jest.fn() } };
  return { PrismaClient: jest.fn(() => m) };
});
jest.mock('web-push', () => ({ setVapidDetails: jest.fn(), sendNotification: jest.fn() }));

const webpush = require('web-push');
const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();
const { sendToParents } = require('../src/services/push');

const abonnement = (n) => ({ id: n, parentId: 1, endpoint: `https://push.example/${n}`, p256dh: 'k', auth: 'a' });
const erreur = (statusCode) => Object.assign(new Error(`push ${statusCode}`), { statusCode });

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  prisma.pushSubscription.deleteMany.mockResolvedValue({ count: 0 });
});
afterEach(() => console.warn.mockRestore());

test('abonnement 410 (et 404) supprimé en base, les autres conservés', async () => {
  prisma.pushSubscription.findMany.mockResolvedValue([abonnement(1), abonnement(2), abonnement(3), abonnement(4)]);
  prisma.pushSubscription.deleteMany.mockResolvedValue({ count: 2 });
  webpush.sendNotification.mockImplementation(async (sub) => {
    if (sub.endpoint.endsWith('/2')) throw erreur(410);
    if (sub.endpoint.endsWith('/3')) throw erreur(404);
    if (sub.endpoint.endsWith('/4')) throw erreur(500); // panne passagère : on garde
    return {};
  });

  const bilan = await sendToParents([1], { title: 't', body: 'b' });
  expect(prisma.pushSubscription.deleteMany).toHaveBeenCalledTimes(1);
  expect(prisma.pushSubscription.deleteMany).toHaveBeenCalledWith({
    where: { endpoint: { in: ['https://push.example/2', 'https://push.example/3'] } },
  });
  expect(bilan).toEqual({ envoyees: 1, echecs: 3, supprimes: 2 });
});

test('aucune suppression quand tout part, ni sur une erreur autre que 404/410', async () => {
  prisma.pushSubscription.findMany.mockResolvedValue([abonnement(1), abonnement(2)]);
  webpush.sendNotification.mockResolvedValueOnce({}).mockRejectedValueOnce(erreur(429));
  const bilan = await sendToParents([1], { title: 't' });
  expect(prisma.pushSubscription.deleteMany).not.toHaveBeenCalled();
  expect(bilan).toEqual({ envoyees: 1, echecs: 1, supprimes: 0 });
});
