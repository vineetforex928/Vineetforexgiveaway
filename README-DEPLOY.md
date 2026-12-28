# VINEETFOREX Giveaway Website — Deploy Guide (Simple Steps)

Ye website kisi bhi browser (Chrome, Safari) mein khulegi — phone, laptop, MacBook sab par.
Poora setup **free** hai. Teen free account banane hain: **GitHub, Neon, Render**.
Total time: lagbhag 15–20 minute. Ek-ek step aaram se karo.

---

## Step 1 — GitHub par code rakho (5 min)

1. Browser mein **github.com** kholo → **Sign up** → apni email se free account banao.
2. Login ke baad upar right side **+** button → **New repository**.
3. Repository name likho: `vineetforex-giveaway` → **Create repository** dabao.
4. Naye page par **"uploading an existing file"** link par click karo.
5. Mac se MacBook par bheji gayi `giveaway-website` folder ki **saari files aur folders**
   (server.js, package.json, public folder, render.yaml, test folder, .env.example, .gitignore)
   drag karke upload box mein daal do.
   - Dhyaan: `node_modules` folder upload **mat** karna (agar dikhe to chhod do).
6. Neeche **Commit changes** dabao. Code GitHub par aa gaya ✅

## Step 2 — Neon par free database banao (5 min)

Entries aur proof screenshots yahi save honge, isliye website restart ho tab bhi data safe rahega.

1. **neon.tech** kholo → **Sign up** → "Continue with GitHub" se login kar lo (sabse aasan).
2. **Create project** dabao. Name: `vineetforex-giveaway` → **Create**.
3. Project khulte hi **Connection string** dikhegi — kuch is tarah:
   `postgresql://user:password@ep-xxxx.aws.neon.tech/neondb?sslmode=require`
4. Us poori line ko **copy** karke Notes mein save kar lo. Ye tumhara `DATABASE_URL` hai.
   - Ye line kisi ko mat bhejna — isme database ka password hai.

## Step 3 — Render par website live karo (5–10 min)

1. **render.com** kholo → **Get Started** → "GitHub" se sign up/login karo.
2. Dashboard par **New +** → **Web Service**.
3. Apni repository `vineetforex-giveaway` choose karo → **Connect**.
   (Agar repo na dikhe, "Configure account" se GitHub permission de do.)
4. Settings aise rakho:
   - **Name:** `vineetforex-giveaway`
   - **Runtime:** Node
   - **Build Command:** `npm install`
   - **Start Command:** `npm start`
   - **Instance Type / Plan:** **Free**
5. Neeche **Environment Variables** mein **Add Environment Variable** se ye 2 cheezein daalo:
   - Key: `DATABASE_URL` → Value: Step 2 mein copy ki gayi Neon wali line
   - Key: `ADMIN_PASSWORD` → Value: apna mazboot admin password khud banao
     (kam se kam 8 characters; yahi password tum aur sir admin panel mein use karoge —
     kisi aur ko mat dena)
6. **Create Web Service / Deploy** dabao. 2–4 minute mein build ho jayega.
7. Upar tumhari website ka link milega, kuch is tarah:
   `https://vineetforex-giveaway.onrender.com`
   Yehi link Chrome mein khulega — yahi Instagram bio, Discord aur story mein lagana hai 🎉

## Step 4 — Pehla giveaway banao

1. Apni website kholo, address ke aakhir mein `/admin` lagao:
   `https://vineetforex-giveaway.onrender.com/admin`
2. `ADMIN_PASSWORD` wala password daalkar login karo.
3. **Create Giveaway** mein Title, Prize, End Date, Winners ki sankhya aur Rules bharo → **Save**.
4. Website ke home page par giveaway aur countdown dikhne lagega. Entry shuru ✅
5. Entries aane par admin panel mein proof screenshot dekhkar **Approve / Reject** karo.
6. Giveaway khatam ho to **Draw Winners** dabao (sirf approved entries mein se winner niklega),
   phir **Announce Winners** dabao — winner sabko website par dikhega.

## Dhyaan dene wali baatein

- **Free plan ki ek kami:** Render free par website 15 minute khali rehne par "so" jati hai.
  Uske baad pehla visitor aaye to khulne mein 30–60 second lag sakte hain. Phir normal chalti hai.
  Giveaway announce karte time story/link se pehle khud ek baar website khol lena, taaki jaag jaye.
- **Data safe hai:** Entries/proof Neon database mein hain, Render restart se kuch delete nahi hota.
- **Password badalna ho** to admin panel ke neeche "Change Admin Password" hai.
  (Render mein `ADMIN_PASSWORD` sirf pehli baar kaam karta hai; uske baad panel se badlo.)
- **Naya giveaway** banana ho to admin panel mein "New Giveaway" dabakar bhar do —
  purana giveaway aur uske winners save rahenge.
- Website mein design/feature change chahiye ho to Mac ko batao; code update karke GitHub par
  dobara upload karne se Render khud nayi version live kar dega.

## Local test (sirf jaankari ke liye)

```
npm install
ADMIN_PASSWORD=test1234 npm start   # http://localhost:3000
npm test                             # 28 automatic checks
```
