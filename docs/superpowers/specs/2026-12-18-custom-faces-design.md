# Custom Faces: Design

Date: 2026-12-18
Status: approved 2026-12-18

**Why:** everyone at the table should be recognisable at a glance, and making a face should be fun. Based on the face builder on cardgames.io, with original art.

## What it does

- A builder with a large live preview, a **Surprise me** button and seven tabs: Skin, Eyes, Hair, Hair color, Mouth, Facial hair and Pre-made. Each choice is drawn on the face made so far.
- Choices: 12 skin colors, 14 eyes and eyewear, 16 hairstyles, 20 hair colors, 12 mouths, and 8 facial hair styles plus none.
- Pre-made: the 12 original faces, plus a dog, cat, bear and robot. People can be changed part by part. The four characters are used as they are; choosing a part goes back to the last person.
- It is on the Profile page. New players still pick one of the 12 quick faces, and can press **Customize**.
- A saved face shows to everyone at once, including during a game. The dealer's hat fits every face. The player code carries it to other devices.
- Everyone who already has a profile keeps the face they have.

**Left out:** a gallery of other people's faces, since the site is private. No cardgames.io art is copied.

## Approaches

1. **Save the chosen parts and let each browser draw the face. Chosen.** Small, sharp at any size, and the existing faces are already drawn in layers.
2. **Add more finished faces.** Simplest, but not customization.
3. **Upload a picture.** Most flexible, but adds file storage, moderation and privacy problems.

## How

- `src/shared/face.ts` lists every part with a stable name, checks faces sent by browsers, and holds the pre-made faces. The server accepts only listed parts.
- Profiles gain a `face` column. Profiles without one use their old face number, which stays in the database so that going back to the previous version still works.
- `avatar: number` becomes `face` wherever a player is described.
