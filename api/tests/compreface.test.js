jest.mock('axios', () => ({ get: jest.fn(), post: jest.fn(), delete: jest.fn() }));

const axios = require('axios');
const compreface = require('../src/services/compreface');

const erreurHttp = (status, data = {}) => Object.assign(new Error(`HTTP ${status}`), { response: { status, data } });

beforeEach(() => {
  jest.resetAllMocks();
  process.env.COMPREFACE_URL = 'http://compreface.test';
  process.env.COMPREFACE_API_KEY = 'cle-de-test';
});

test('form-data est une dépendance déclarée', () => {
  expect(require('../package.json').dependencies['form-data']).toBeDefined();
});

describe('reconnaitre', () => {
  test('accepte un Buffer en mémoire et renvoie result', async () => {
    axios.post.mockResolvedValue({ data: { result: [{ box: {}, subjects: [] }] } });

    const r = await compreface.reconnaitre(Buffer.from('jpeg'));

    expect(r).toHaveLength(1);
    const [url, , options] = axios.post.mock.calls[0];
    expect(url).toBe('http://compreface.test/api/v1/recognition/recognize?limit=5&det_prob_threshold=0.8');
    expect(options.timeout).toBeGreaterThan(0);
    expect(options.headers['x-api-key']).toBe('cle-de-test');
    expect(options.headers['content-type']).toMatch(/^multipart\/form-data/);
  });

  test('400 / code 28 (aucun visage) → tableau vide, pas une erreur', async () => {
    axios.post.mockRejectedValue(erreurHttp(400, { code: 28, message: 'No face is found in the given image' }));

    await expect(compreface.reconnaitre(Buffer.from('jpeg'))).resolves.toEqual([]);
  });

  test('un autre 400 ou une erreur réseau remonte', async () => {
    axios.post.mockRejectedValueOnce(erreurHttp(400, { code: 12 }));
    await expect(compreface.reconnaitre(Buffer.from('jpeg'))).rejects.toMatchObject({ response: { status: 400 } });

    axios.post.mockRejectedValueOnce(Object.assign(new Error('refus'), { code: 'ECONNREFUSED' }));
    await expect(compreface.reconnaitre(Buffer.from('jpeg'))).rejects.toMatchObject({ code: 'ECONNREFUSED' });
  });
});

describe('ping', () => {
  test('clé absente ou valeur d\'exemple → non-configure, sans appel réseau', async () => {
    for (const cle of ['', 'set-after-first-start', 'change-me']) {
      process.env.COMPREFACE_API_KEY = cle;
      expect(compreface.estConfigure()).toBe(false);
      await expect(compreface.ping()).resolves.toBe('non-configure');
    }
    expect(axios.get).not.toHaveBeenCalled();
  });

  test('sonde légère : une seule entrée paginée, avec délai d\'expiration', async () => {
    axios.get.mockResolvedValue({ data: {} });

    await expect(compreface.ping()).resolves.toBe('ok');

    const [url, options] = axios.get.mock.calls[0];
    expect(url).toBe('http://compreface.test/api/v1/recognition/faces');
    expect(options.params).toEqual({ page: 0, size: 1 });
    expect(options.timeout).toBeGreaterThan(0);
    expect(options.timeout).toBeLessThanOrEqual(5000);
  });

  test('erreur → injoignable', async () => {
    axios.get.mockRejectedValue(new Error('ECONNREFUSED'));
    await expect(compreface.ping()).resolves.toBe('injoignable');
  });
});

test('tous les appels HTTP portent un délai d\'expiration', async () => {
  axios.post.mockResolvedValue({ data: { subject: 's', result: [] } });
  axios.delete.mockResolvedValue({});
  axios.get.mockResolvedValue({ data: {} });

  await compreface.creerSujet('s');
  await compreface.ajouterImageBuffer('s', Buffer.from('jpeg'));
  await compreface.reconnaitre(Buffer.from('jpeg'));
  await compreface.supprimerSujet('s');
  await compreface.ping();

  for (const appel of axios.post.mock.calls) expect(appel[2].timeout).toBeGreaterThan(0);
  expect(axios.delete.mock.calls[0][1].timeout).toBeGreaterThan(0);
  expect(axios.get.mock.calls[0][1].timeout).toBeGreaterThan(0);
});
