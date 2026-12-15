const nodemailer = require('nodemailer');
const path = require('path');

const transporter = nodemailer.createTransport({
  host: process.env.SMTP_HOST,
  port: Number(process.env.SMTP_PORT),
  auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
  pool: true, // connexions réutilisées (envois d'invitations en lot)
});

const ORANGE = '#EB7F3D';

// Logo intégré en ligne (CID) — s'affiche même si le client mail bloque les images distantes.
const LOGO_CID = 'logobru@photobruchesi.ca';
const LOGO_ATTACHMENT = {
  filename: 'camp-bruchesi.png',
  path: path.join(__dirname, '../assets/logo-campbru.png'),
  cid: LOGO_CID,
};

// Gabarit HTML commun — en-tête orange + logo (médaillon blanc), carte centrée, pied de page.
function layout(innerHtml) {
  return `
  <div style="margin:0;padding:0;background:#f4f4f5;font-family:'Segoe UI',Helvetica,Arial,sans-serif;color:#1f2937;">
    <div style="max-width:560px;margin:0 auto;padding:24px 12px;">
      <div style="background:${ORANGE};border-radius:16px 16px 0 0;padding:26px 24px;text-align:center;">
        <span style="display:inline-block;background:#ffffff;border-radius:14px;padding:12px 18px;">
          <img src="cid:${LOGO_CID}" alt="Camp Bruchési" width="118" style="display:block;max-width:118px;height:auto;" />
        </span>
      </div>
      <div style="background:#ffffff;border-radius:0 0 16px 16px;padding:28px 24px;box-shadow:0 1px 3px rgba(0,0,0,0.08);">
        ${innerHtml}
      </div>
      <p style="text-align:center;color:#9ca3af;font-size:11px;line-height:1.6;margin:18px 8px 0;">
        Camp Bruchési — Bruchési Photos<br/>
        Vous recevez ce courriel parce que votre enfant est inscrit à un camp du Camp Bruchési.
      </p>
    </div>
  </div>`;
}

function btn(url, label) {
  return `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:18px auto;"><tr><td
    style="border-radius:10px;background:${ORANGE};">
    <a href="${url}" style="display:inline-block;padding:14px 28px;color:#ffffff;font-weight:700;
      font-size:15px;text-decoration:none;border-radius:10px;">${label}</a>
  </td></tr></table>`;
}

// Encart confidentialité — réutilisé dans tous les courriels destinés aux parents.
function encadreConfidentialite() {
  return `
  <div style="margin-top:22px;background:#FDF4EC;border-left:4px solid ${ORANGE};border-radius:8px;padding:16px 18px;">
    <p style="margin:0 0 6px;font-weight:700;font-size:14px;color:#B85621;">🔒 Vos données restent au camp</p>
    <p style="margin:0;font-size:13px;line-height:1.6;color:#4b5563;">
      Les photos et les renseignements de votre enfant sont hébergés sur le matériel du Camp Bruchési,
      ici au Québec. La <strong>reconnaissance faciale s'effectue localement</strong>, sur nos propres serveurs.
      Aucune photo, aucun visage, aucune donnée personnelle n'est transmis à Google, Apple, Facebook
      ou à un quelconque géant du web.
    </p>
  </div>`;
}

// Les 3 étapes à faire à la première connexion.
function etapesParent() {
  return `
  <p style="margin:22px 0 10px;font-weight:700;font-size:15px;color:#1f2937;">À votre première connexion, 3 petites étapes :</p>
  <table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;">
    <tr><td style="padding:8px 0;vertical-align:top;width:34px;font-size:20px;">📸</td>
      <td style="padding:8px 0;font-size:13px;line-height:1.55;color:#4b5563;">
        <strong style="color:#1f2937;">Ajoutez une photo de référence</strong> de votre enfant (un portrait clair du visage).
        Elle aide à le reconnaître automatiquement sur les photos du camp.</td></tr>
    <tr><td style="padding:8px 0;vertical-align:top;width:34px;font-size:20px;">🔐</td>
      <td style="padding:8px 0;font-size:13px;line-height:1.55;color:#4b5563;">
        <strong style="color:#1f2937;">Autorisez la reconnaissance faciale</strong> — un consentement requis par
        la Loi 25, que vous pouvez retirer en tout temps.</td></tr>
    <tr><td style="padding:8px 0;vertical-align:top;width:34px;font-size:20px;">🔔</td>
      <td style="padding:8px 0;font-size:13px;line-height:1.55;color:#4b5563;">
        <strong style="color:#1f2937;">Activez les notifications</strong> pour être averti dès qu'une nouvelle
        photo de votre enfant est approuvée.</td></tr>
  </table>`;
}

// Durées et règle de réutilisation annoncées ci-dessous = comportement réel du code :
// - lien d'accueil : 7 jours (admin.js, LIEN_ACCUEIL_TTL_MS) ;
// - lien de connexion : 24 heures (routes/auth.js, LOGIN_LINK_TTL_MS) ;
// - les deux restent utilisables 1 heure après la première utilisation (REUSE_WINDOW_MS) ;
// - lien de réinitialisation : 24 heures, usage unique (routes/employes.js, RESET_TTL_MS).
// Si une de ces constantes change, corriger le texte ici.

// Invitation initiale (envoyée par l'admin) — accueil complet avec étapes + confidentialité.
async function sendInvitation(email, token) {
  const url = `${process.env.APP_URL}/auth/verify?token=${token}`;
  await transporter.sendMail({
    from: process.env.EMAIL_FROM,
    to: email,
    subject: 'Bienvenue sur Bruchési Photos — accédez aux photos de votre enfant',
    attachments: [LOGO_ATTACHMENT],
    html: layout(`
      <p style="margin:0 0 10px;font-size:16px;">Bonjour,</p>
      <p style="margin:0 0 6px;font-size:14px;line-height:1.6;color:#4b5563;">
        Le Camp Bruchési met à votre disposition <strong>Bruchési Photos</strong>, un espace privé et sécurisé
        pour suivre les photos de votre enfant durant son séjour. Cliquez ci-dessous pour activer votre accès :
      </p>
      ${btn(url, 'Accéder à Bruchési Photos')}
      <p style="margin:0;font-size:12px;color:#9ca3af;text-align:center;">
        Ce lien est personnel et valable 7 jours. Après sa première utilisation, il reste utilisable
        pendant 1 heure (pour un deuxième appareil) ; ensuite, demandez-en un nouveau depuis la page de connexion.
      </p>
      ${etapesParent()}
      ${encadreConfidentialite()}
    `),
  });
}

// Lien de connexion en libre-service (demandé depuis la page de connexion) — version courte.
async function sendMagicLink(email, token) {
  const url = `${process.env.APP_URL}/auth/verify?token=${token}`;
  await transporter.sendMail({
    from: process.env.EMAIL_FROM,
    to: email,
    subject: 'Votre lien de connexion — Bruchési Photos',
    attachments: [LOGO_ATTACHMENT],
    html: layout(`
      <p style="margin:0 0 10px;font-size:16px;">Bonjour,</p>
      <p style="margin:0 0 6px;font-size:14px;line-height:1.6;color:#4b5563;">
        Voici votre lien pour accéder aux photos de votre enfant :
      </p>
      ${btn(url, 'Accéder à mes photos')}
      <p style="margin:0;font-size:12px;color:#9ca3af;text-align:center;">
        Ce lien est valable 24 heures. Après sa première utilisation, il reste utilisable pendant 1 heure
        (pour un deuxième appareil) ; ensuite, demandez-en un nouveau depuis la page de connexion.
      </p>
      ${encadreConfidentialite()}
    `),
  });
}

async function sendPasswordReset(email, token) {
  const url = `${process.env.APP_URL}/reset-password?token=${token}`;
  await transporter.sendMail({
    from: process.env.EMAIL_FROM,
    to: email,
    subject: 'Réinitialisation de votre mot de passe — Bruchési Photos',
    attachments: [LOGO_ATTACHMENT],
    html: layout(`
      <p style="margin:0 0 10px;font-size:16px;">Bonjour,</p>
      <p style="margin:0 0 6px;font-size:14px;line-height:1.6;color:#4b5563;">
        Vous avez demandé à réinitialiser votre mot de passe. Cliquez ci-dessous :
      </p>
      ${btn(url, 'Choisir un nouveau mot de passe')}
      <p style="margin:0;font-size:12px;color:#9ca3af;text-align:center;">
        Lien valable 24 heures et à usage unique. Si vous n'êtes pas à l'origine de cette demande, ignorez ce courriel.
      </p>
    `),
  });
}

module.exports = { sendMagicLink, sendInvitation, sendPasswordReset };
