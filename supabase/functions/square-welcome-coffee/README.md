# Square welcome coffee

Customer copy: **Join Le Yard Rewards. Enjoy any coffee, any size, free on your second visit. One per new member at Le Yard Café, 140 Church Street.**

This receiver is independent of the Operations app. Use it with a Square Customer Directory text field named **Welcome Coffee**. It records eligibility on a signed Square `loyalty.account.created` event. Staff check the field in Square, confirm the guest is returning, mark it **Redeemed** and comp the selected coffee including the size charge. A repeated event won't reset a redeemed field. This flow requires staff confirmation at the register.

Deploy this function with the Square signature verification in place. In the Le Yard project’s Edge Function Secrets, set `LY_SQUARE_WELCOME_SIGNATURE_KEY` from the new Square subscription, `LY_SQUARE_WELCOME_ACCESS_TOKEN` from a production Square connection with customer read and write access, `LY_SQUARE_WELCOME_ATTRIBUTE_KEY` to the field’s exact API key, and `LY_SQUARE_WELCOME_START_AT` to the approved UTC launch instant. Use the exact HTTPS URL in `index.ts` for the webhook. Add only the enrollment event to this new subscription. Keep the original Operations webhook subscription in place for existing Square events.

Connect and verify the new subscription before advertising the offer. Use a fresh enrollment to check that the offer appears in the Square customer profile, then verify a return checkout and repeat delivery of the enrollment event. Only the profile’s welcome coffee status is written to Square. The receiver does not persist or log enrollment phone numbers.
