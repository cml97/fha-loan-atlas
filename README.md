# FHA Loan Atlas

A searchable atlas of every FHA multifamily insured loan: about 15,800 active and
59,000 terminated loans, from HUD's monthly files. It has a table, map, lender
rollups and a page for each property, with links to Mason's PBS8 database for
properties with Section 8 contracts.

This repo is the website only. The data lives in the private `cml97/fha-loan-data`
repo and reaches the site through a Cloudflare Worker that requires a Greysteel
Microsoft sign-in, so nothing here holds HUD data.

    docs/                 the website, served by GitHub Pages
      index.html          loans table: active, terminated, or all
      map.html            map of active loans
      lenders.html        servicer and holder rollups
      property.html       one loan, with Section 8 and loan history
      assets/config.js    where the data comes from (the Worker URL)

## Preview locally

Build the data in the data repo, link it in, and point config at it:

    ln -s ../../fha-loan-data/data docs/data
    # in docs/assets/config.js, set window.ATLAS_DATA_BASE = "data"
    cd docs && python -m http.server 8000

`docs/data/` is ignored by git. Never commit it, because this repo is public.
