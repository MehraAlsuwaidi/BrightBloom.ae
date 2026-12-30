// Starting content for a new site. All of it can be edited or removed in the admin panel.
const S = '/assets/samples/';

export function seed(db) {
  if (db.get("SELECT 1 FROM settings WHERE key = 'seeded'")) return;

  [
    ['Moments', 'Custom 9:16 videos and images with your characters, ready to share on WhatsApp and Instagram.', 'wedding.mp4'],
    ['Birthdays', 'A short animated story starring the people you are celebrating.', 'birthday.mp4'],
    ['Graduation', 'Announce the big day with a video made around your graduate.', 'graduation.mp4'],
  ].forEach(([word, subtitle, media], sort) => db.insert('slides', { word, subtitle, media: S + media, sort }));

  [
    ['Sample: wedding invitation', 'wedding.mp4'], ['Sample: birthday video', 'birthday.mp4'],
    ['Sample: graduation video', 'graduation.mp4'], ['Sample: Eid greeting', 'eid.mp4'],
    ['Sample: baby announcement', 'baby.jpg'], ['Sample: engagement card', 'engagement.jpg'],
    ['Sample: National Day greeting', 'national.jpg'], ['Sample: shop opening', 'opening.jpg'],
  ].forEach(([title, media], sort) => db.insert('works', { title, media: S + media, sort }));

  [
    ['Eid greeting video', 'A ready-made Eid greeting in 9:16. We add your family name.', 120, 'eid.mp4'],
    ['Baby announcement image', 'A soft announcement card with your baby’s name and date.', 80, 'baby.jpg'],
    ['Engagement card', 'A floral engagement image with your names and date.', 90, 'engagement.jpg'],
    ['Shop opening story', 'An opening announcement for your business story.', 100, 'opening.jpg'],
  ].forEach(([title, description, price, media], sort) =>
    db.insert('products', { title, description, price, media: S + media, sort }));

  [
    ['How do I order?', 'Tap Order now, choose a package or build your own, add your details and submit. We review the request and notify you when it is approved.'],
    ['When do I pay?', 'Custom orders are paid after we approve them, using the Pay button in My orders. Ready-made designs are paid when you buy them. Payments are handled by Ziina.'],
    ['What counts as a character?', 'Each person or mascot drawn into your video. Two are included, and each extra one is added to the price.'],
    ['What size are the videos and images?', 'Vertical 9:16, which fits WhatsApp status, Instagram stories, reels and Snapchat.'],
    ['How do I receive my design?', 'When it is ready, a download button appears on your order and you get a notification.'],
  ].forEach(([question, answer], sort) => db.insert('faqs', { question, answer, sort }));

  db.setSetting('seeded', true);
}
