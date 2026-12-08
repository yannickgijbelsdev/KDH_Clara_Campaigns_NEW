# Clara Campaigns

Newsletter and marketing tool of the Clara family — live at **campaigns.koodh.com**.

This repository is Clara Campaigns (from `Clara_Campaigns_Release`) with the new dark Clara design applied:
floating rail on the left, round top-bar controls, big page headings and the profile dock bottom right.

- `frontend/clara-palette.js` maps the Tailwind colour classes used in the pages to the dark Clara palette.
  Wrap anything that must stay light (email previews, the public subscribe page) in `className="light-scope"`.
- `frontend/src/components/AppLayout.js` holds the rail, top bar, dock and page heading.
- Backend (FastAPI) is unchanged.
