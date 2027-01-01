// Success-moment copy — pure logic, no React Native imports.
// Unit-tested in test/sync-account.test.mjs.
//
// Gleeful but professional: the tailor just did real work, so the words
// celebrate it with the customer's name, the garment and the delivery
// day — never generic confetti-speak, never pressure.

export type SuccessKind =
  | 'job_created'
  | 'customer_added'
  | 'payment_recorded'
  | 'design_approved'
  | 'invoice_sent'
  | 'cutting_started'
  | 'sewing_started'
  | 'finishing_started'
  | 'measurements_saved'
  | 'ready_pickup'
  | 'job_delivered';

export interface SuccessContext {
  customerName?: string;
  garment?: string;
  deliveryLabel?: string;
  amountLabel?: string;
  balanceLabel?: string;
}

export interface SuccessCopy {
  title: string;
  body: string;
  chip: string;
}

function firstName(name?: string): string {
  return name?.trim().split(/\s+/)[0] || 'your customer';
}

/** Stable pick from variants, seeded so re-renders never reshuffle. */
export function pickVariant<T>(variants: T[], seed: string): T {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return variants[hash % variants.length];
}

export function successCopy(
  kind: SuccessKind,
  context: SuccessContext,
  seed: string
): SuccessCopy {
  const name = firstName(context.customerName);
  const garment = context.garment?.trim() || 'outfit';
  const delivery = context.deliveryLabel?.trim();
  const amount = context.amountLabel?.trim();
  const balance = context.balanceLabel?.trim();

  switch (kind) {
    case 'job_created': {
      const title = pickVariant(
        [
          `Beautiful — ${name}'s ${garment} is on the books`,
          `Stitched into the book: ${name}'s ${garment}`,
          `${name}'s ${garment} is officially in motion`,
        ],
        seed
      );
      const body = pickVariant(
        [
          delivery
            ? `Lovely work. Delivery is ${delivery} — we'll keep the day in sight so it never sneaks up on you.`
            : `Lovely work. The job is saved with everything you entered, ready when you are.`,
          delivery
            ? `That's the hard part done. ${delivery} is the day — measurements, photos and money are all tucked in.`
            : `That's the hard part done. Measurements, photos and money are all tucked in.`,
        ],
        seed + ':body'
      );
      return {
        title,
        body,
        chip: delivery ? `${garment} · ${delivery}` : garment,
      };
    }
    case 'customer_added': {
      const title = pickVariant(
        [
          `${name} is in your book`,
          `Welcome, ${name} — saved and sorted`,
        ],
        seed
      );
      return {
        title,
        body: `Their number and notes are safe here. Start a job whenever the fabric arrives.`,
        chip: context.customerName?.trim() || name,
      };
    }
    case 'payment_recorded': {
      const title = pickVariant(
        [
          amount ? `${amount} recorded — nicely done` : 'Payment recorded — nicely done',
          amount ? `Money in: ${amount}` : 'Money in, book updated',
        ],
        seed
      );
      return {
        title,
        body: balance
          ? `${name}'s balance is now ${balance}. The book is up to date.`
          : `${name}'s book is up to date.`,
        chip: amount ? `${amount} · ${name}` : name,
      };
    }
    case 'design_approved': {
      const title = pickVariant(
        [
          `Approved — ${name} will love this direction`,
          `Locked in. That design is the one`,
        ],
        seed
      );
      return {
        title,
        body: `The approved sample is saved to the job, so cutting day starts with zero guesswork.`,
        chip: garment,
      };
    }
    case 'cutting_started': {
      return {
        title: pickVariant(
          [
            `Scissors out — ${name}'s ${garment} is being cut`,
            `First cut made on ${name}'s ${garment}`,
          ],
          seed
        ),
        body: `The cloth is on the table and the pattern is marked. Measure twice, cut once — you've got this.`,
        chip: `${garment} · Started`,
      };
    }
    case 'sewing_started': {
      return {
        title: pickVariant(
          [
            `Needle in — ${name}'s ${garment} is under the machine`,
            `Stitching has begun on ${name}'s ${garment}`,
          ],
          seed
        ),
        body: delivery
          ? `Pieces are coming together. Delivery ${delivery} is well in sight.`
          : `Pieces are coming together, seam by seam.`,
        chip: `${garment} · Started`,
      };
    }
    case 'finishing_started': {
      return {
        title: `Almost there — ${name}'s ${garment} is nearly ready`,
        body: `Buttons, hems and the final press. This is where good work becomes great work.`,
        chip: `${garment} · Started`,
      };
    }
    case 'measurements_saved': {
      return {
        title: pickVariant(
          [
            `${name}'s measurements are saved`,
            `Tape rolled up — ${name} is measured`,
          ],
          seed
        ),
        body: `Every number is tucked into ${name}'s book, ready for cutting day and the next outfit after this one.`,
        chip: context.customerName?.trim() || name,
      };
    }
    case 'ready_pickup': {
      return {
        title: pickVariant(
          [
            `Ready and hanging — ${name}'s ${garment} is done`,
            `Pressed, hung, perfect: ${name}'s ${garment}`,
          ],
          seed
        ),
        body: balance
          ? `A quick WhatsApp and it is on its way home. Balance left: ${balance}.`
          : `A quick WhatsApp and it is on its way home.`,
        chip: `${garment} · Ready`,
      };
    }
    case 'job_delivered': {
      return {
        title: pickVariant(
          [
            `Delivered — ${name} leaves smiling`,
            `Another happy customer: ${name}'s ${garment}`,
          ],
          seed
        ),
        body: `Work like this brings the next customer through the door. Beautifully done.`,
        chip: `${garment} · Delivered`,
      };
    }
    case 'invoice_sent': {
      const title = pickVariant(
        [
          `Invoice on its way`,
          `Sent — clear, neat, professional`,
        ],
        seed
      );
      return {
        title,
        body: amount
          ? `${amount}, itemised and tidy. The kind of invoice that gets paid without questions.`
          : `Itemised and tidy. The kind of invoice that gets paid without questions.`,
        chip: amount || 'Invoice',
      };
    }
  }
}
