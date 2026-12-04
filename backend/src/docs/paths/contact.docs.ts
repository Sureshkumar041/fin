import type { ApiDocsModule } from '../types';
import { errorResponse, ref } from '../types';

const exampleContact = {
  id: '1d4e8f2a-6b3c-4a9d-8e7f-5c2b1a0d9e8f',
  name: 'Rahul',
  owesYou: 500,
  createdAt: '2026-09-23T10:03:36.757Z',
  updatedAt: '2026-09-23T10:03:36.757Z',
};

const exampleContactExpenses = {
  contact: exampleContact,
  filter: { from: null, to: null },
  summary: {
    pendingTotal: 500,
    settledTotal: 300,
    shareTotal: 800,
    expensesTotal: 2400,
    pendingCount: 1,
    settledCount: 1,
  },
  expenses: [
    {
      participantId: '5b2c9e1a-7d4f-4c3b-8a6e-1f0d9c8b7a6e',
      expense: {
        id: '9c8b7a6e-5d4c-4b3a-9f2e-1d0c9b8a7f6e',
        description: 'Dinner at Toit',
        expenseDate: '2026-09-22',
        amount: 1500,
        splitMethod: 'EQUAL',
        category: { id: '3f2e1d0c-9b8a-4f7e-8d6c-5b4a3f2e1d0c', name: 'Food' },
      },
      shareAmount: 500,
      percentage: null,
      status: 'PENDING',
      settledAt: null,
    },
    {
      participantId: '6c3d0f2b-8e5a-4d4c-9b7f-2a1e0d9c8b7f',
      expense: {
        id: '0d9c8b7f-6e5d-4c4b-8a3f-2e1d0c9b8a7f',
        description: 'Cab to airport',
        expenseDate: '2026-09-10',
        amount: 900,
        splitMethod: 'PERCENTAGE',
        category: { id: '4a3f2e1d-0c9b-4a8f-9e7d-6c5b4a3f2e1d', name: 'Travel' },
      },
      shareAmount: 300,
      percentage: 33.33,
      status: 'PAID',
      settledAt: '2026-09-12T08:15:00.000Z',
    },
  ],
};

// GET /contacts/{id}/expenses?from=2026-09-15&to=2026-09-30: only the dinner.
// owesYou stays the all-dates total.
const exampleContactExpensesFiltered = {
  contact: exampleContact,
  filter: { from: '2026-09-15', to: '2026-09-30' },
  summary: {
    pendingTotal: 500,
    settledTotal: 0,
    shareTotal: 500,
    expensesTotal: 1500,
    pendingCount: 1,
    settledCount: 0,
  },
  expenses: [exampleContactExpenses.expenses[0]],
};

const exampleShareIds = ['5b2c9e1a-7d4f-4c3b-8a6e-1f0d9c8b7a6e', '7d4e1a3c-9f6b-4e5d-8c0a-3b2f1e0d9c8a'];

const settlementExamples = {
  byIds: {
    summary: 'Mark selected shares as paid',
    value: { status: 'PAID', participantIds: exampleShareIds, expectedCount: 2, expectedTotal: 750 },
  },
  byRange: {
    summary: 'Mark all pending shares from 1 Oct to 31 Oct 2026 as paid',
    value: { status: 'PAID', range: { from: '2026-10-01', to: '2026-10-31' }, expectedCount: 3, expectedTotal: 420 },
  },
  allDates: {
    summary: 'Mark ALL pending shares of this contact as paid (range: {} = all dates)',
    value: { status: 'PAID', range: {}, expectedCount: 5, expectedTotal: 1250.5 },
  },
  undo: {
    summary: 'Undo: mark paid shares as pending again (clears settledAt)',
    value: { status: 'PENDING', participantIds: [exampleShareIds[0]], expectedCount: 1, expectedTotal: 500 },
  },
};

const settlementResponses = {
  paid: {
    summary: 'Two shares marked paid',
    value: {
      status: 'PAID',
      updated: { count: 2, total: 750 },
      skipped: { count: 0, total: 0 },
      contact: { ...exampleContact, owesYou: 0 },
    },
  },
  repeat: {
    summary: 'Repeated request: already paid, nothing changed (idempotent)',
    value: {
      status: 'PAID',
      updated: { count: 0, total: 0 },
      skipped: { count: 2, total: 750 },
      contact: { ...exampleContact, owesYou: 0 },
    },
  },
  emptyRange: {
    summary: 'Nothing pending in the range',
    value: {
      status: 'PAID',
      updated: { count: 0, total: 0 },
      skipped: { count: 0, total: 0 },
      contact: exampleContact,
    },
  },
};

const contactResponse = (description: string, example = exampleContact) => ({
  description,
  content: {
    'application/json': { schema: ref.schema('ContactResponse'), example: { contact: example } },
  },
});

const invalidId = errorResponse('`id` is not a valid UUID', {
  code: 'BAD_REQUEST',
  message: 'Invalid URL parameters',
  details: { id: ['Invalid id'] },
});

const notFound = errorResponse("Contact doesn't exist or belongs to another user", {
  code: 'NOT_FOUND',
  message: 'Contact not found',
});

const duplicateName = errorResponse('Another contact of this user has the same name (case-insensitive)', {
  code: 'CONFLICT',
  message: 'A contact with this name already exists',
});

const body = {
  required: true,
  content: { 'application/json': { schema: ref.schema('ContactInput') } },
};

export const contactDocs: ApiDocsModule = {
  tag: {
    name: 'Contacts',
    description:
      'People the logged-in user splits expenses with. Contacts are not app users and cannot log in. Names are unique per user, ignoring case.',
  },

  schemas: {
    // services/contact.service.ts ContactResponse
    Contact: {
      type: 'object',
      required: ['id', 'name', 'owesYou', 'createdAt', 'updatedAt'],
      properties: {
        id: { type: 'string', format: 'uuid' },
        name: { type: 'string', maxLength: 100 },
        owesYou: {
          type: 'number',
          minimum: 0,
          description: "Total of this contact's PENDING shares on your split expenses. PAID shares are not counted.",
        },
        createdAt: { type: 'string', format: 'date-time' },
        updatedAt: { type: 'string', format: 'date-time' },
      },
      example: exampleContact,
    },
    ContactResponse: {
      type: 'object',
      required: ['contact'],
      properties: { contact: ref.schema('Contact') },
    },
    ContactListResponse: {
      type: 'object',
      required: ['contacts'],
      properties: { contacts: { type: 'array', items: ref.schema('Contact') } },
    },
    // services/contact.service.ts ContactExpensesResponse
    ContactExpensesResponse: {
      type: 'object',
      required: ['contact', 'filter', 'summary', 'expenses'],
      properties: {
        contact: {
          ...ref.schema('Contact'),
          description: '`owesYou` is always the total for all dates, whatever the filter.',
        },
        filter: {
          type: 'object',
          description: 'The expense-date filter applied (inclusive); null where not given.',
          required: ['from', 'to'],
          properties: {
            from: { type: ['string', 'null'], format: 'date' },
            to: { type: ['string', 'null'], format: 'date' },
          },
        },
        summary: {
          type: 'object',
          description: 'Totals of the listed (filtered) expenses only.',
          required: ['pendingTotal', 'settledTotal', 'shareTotal', 'expensesTotal', 'pendingCount', 'settledCount'],
          properties: {
            pendingTotal: {
              type: 'number',
              description: "Sum of the contact's PENDING shares in the filter. Equals `contact.owesYou` when there is no filter.",
            },
            settledTotal: { type: 'number', description: "Sum of the contact's PAID shares" },
            shareTotal: { type: 'number', description: 'pendingTotal + settledTotal' },
            expensesTotal: { type: 'number', description: 'Sum of the full amounts of these expenses (everyone\'s shares)' },
            pendingCount: { type: 'integer' },
            settledCount: { type: 'integer' },
          },
        },
        expenses: {
          type: 'array',
          description: 'Newest expense first (by expenseDate, then creation time)',
          items: {
            type: 'object',
            required: ['participantId', 'expense', 'shareAmount', 'percentage', 'status', 'settledAt'],
            properties: {
              participantId: {
                type: 'string',
                format: 'uuid',
                description:
                  'Settle this share with POST /contacts/{id}/settlement (participantIds) or PATCH /expenses/{id}/split/participants/{participantId}',
              },
              expense: {
                type: 'object',
                required: ['id', 'description', 'expenseDate', 'amount', 'splitMethod', 'category'],
                properties: {
                  id: { type: 'string', format: 'uuid' },
                  description: { type: ['string', 'null'] },
                  expenseDate: { type: 'string', format: 'date' },
                  amount: { type: 'number', description: 'Full amount you paid' },
                  splitMethod: { type: 'string', enum: ['EQUAL', 'CUSTOM', 'PERCENTAGE'] },
                  category: {
                    type: 'object',
                    required: ['id', 'name'],
                    properties: { id: { type: 'string', format: 'uuid' }, name: { type: 'string' } },
                  },
                },
              },
              shareAmount: { type: 'number', description: "This contact's share, as calculated when the split was saved" },
              percentage: { type: ['number', 'null'], description: 'Set for PERCENTAGE splits only' },
              status: { type: 'string', enum: ['PENDING', 'PAID'] },
              settledAt: { type: ['string', 'null'], format: 'date-time', description: 'Set when PAID' },
            },
          },
        },
      },
      example: exampleContactExpenses,
    },
    // validators/contact.validator.ts settlementSchema
    SettlementInput: {
      type: 'object',
      description:
        'Exactly one of `participantIds` or `range`. `expectedCount` / `expectedTotal` are what the user confirmed: required with `range`, optional with `participantIds`.',
      required: ['status'],
      properties: {
        status: { type: 'string', enum: ['PAID', 'PENDING'], description: 'The status to set' },
        participantIds: {
          type: 'array',
          minItems: 1,
          maxItems: 500,
          uniqueItems: true,
          items: { type: 'string', format: 'uuid' },
          description:
            "Shares (participant ids from GET /contacts/{id}/expenses). Every one must be this contact's share on your expense, or nothing changes (404).",
        },
        range: {
          type: 'object',
          description:
            'Every share of this contact whose expense date is within `from`..`to`, inclusive. Either side may be left out; `{}` means all dates.',
          properties: {
            from: { type: 'string', format: 'date' },
            to: { type: 'string', format: 'date', description: 'Must be on or after `from`' },
          },
        },
        expectedCount: {
          type: 'integer',
          minimum: 0,
          description: 'How many shares the user confirmed will change. If different, nothing changes (409).',
        },
        expectedTotal: {
          type: 'number',
          minimum: 0,
          description: 'Total of the shares the user confirmed will change, at most 2 decimals. If different, nothing changes (409).',
        },
      },
      oneOf: [
        { required: ['participantIds'], not: { required: ['range'] } },
        { required: ['range', 'expectedCount', 'expectedTotal'], not: { required: ['participantIds'] } },
      ],
      example: settlementExamples.byIds.value,
    },
    // services/contact.service.ts SettlementResponse
    SettlementResponse: {
      type: 'object',
      required: ['status', 'updated', 'skipped', 'contact'],
      properties: {
        status: { type: 'string', enum: ['PAID', 'PENDING'] },
        updated: { ...ref.schema('MoneyCount'), description: 'Shares whose status this request changed' },
        skipped: {
          ...ref.schema('MoneyCount'),
          description: 'Selected shares that already had the requested status (left untouched)',
        },
        contact: { ...ref.schema('Contact'), description: 'With the new `owesYou`' },
      },
      example: settlementResponses.paid.value,
    },
    MoneyCount: {
      type: 'object',
      required: ['count', 'total'],
      properties: {
        count: { type: 'integer', minimum: 0 },
        total: { type: 'number', minimum: 0, description: 'Summed in paise, so exact to 2 decimals' },
      },
    },
    // validators/contact.validator.ts: create and update use the same rules.
    ContactInput: {
      type: 'object',
      required: ['name'],
      properties: {
        name: {
          type: 'string',
          minLength: 1,
          maxLength: 100,
          description: 'Trimmed before validation and stored trimmed',
        },
      },
      example: { name: 'Rahul' },
    },
  },

  paths: {
    '/contacts': {
      get: {
        tags: ['Contacts'],
        summary: 'List contacts',
        description: 'All contacts of the logged-in user, sorted by name, each with the amount they still owe you.',
        operationId: 'listContacts',
        responses: {
          200: {
            description: 'The contacts',
            content: {
              'application/json': {
                schema: ref.schema('ContactListResponse'),
                example: {
                  contacts: [
                    { ...exampleContact, id: '8a7b6c5d-4e3f-4a2b-9c1d-0e9f8a7b6c5d', name: 'Priya', owesYou: 0 },
                    exampleContact,
                  ],
                },
              },
            },
          },
          401: ref.response('Unauthorized'),
          500: ref.response('InternalError'),
        },
      },
      post: {
        tags: ['Contacts'],
        summary: 'Create a contact',
        operationId: 'createContact',
        requestBody: body,
        responses: {
          201: contactResponse('Contact created. `owesYou` is always 0 for a new contact.', {
            ...exampleContact,
            owesYou: 0,
          }),
          400: errorResponse('Validation failed or body is not valid JSON', {
            code: 'BAD_REQUEST',
            message: 'Validation failed',
            details: { name: ['Name is required'] },
          }),
          401: ref.response('Unauthorized'),
          409: duplicateName,
          500: ref.response('InternalError'),
        },
      },
    },

    '/contacts/{id}/expenses': {
      parameters: [ref.parameter('IdParam')],
      get: {
        tags: ['Contacts'],
        summary: "List a contact's split expenses",
        description:
          "Every split expense of yours this contact is on, with their share of each and its settlement status, plus totals. Your own share is never included.",
        operationId: 'listContactExpenses',
        parameters: [ref.parameter('FromDateQuery'), ref.parameter('ToDateQuery')],
        responses: {
          200: {
            description:
              'The expenses and totals. `expenses` is empty if the contact is on no split, or none is in the filter.',
            content: {
              'application/json': {
                schema: ref.schema('ContactExpensesResponse'),
                examples: {
                  allDates: { summary: 'No filter', value: exampleContactExpenses },
                  filtered: { summary: '?from=2026-09-15&to=2026-09-30', value: exampleContactExpensesFiltered },
                },
              },
            },
          },
          400: {
            description: 'Invalid `id`, or invalid `from` / `to`',
            content: {
              'application/json': {
                schema: ref.schema('Error'),
                examples: {
                  invalidId: { summary: 'Invalid id', value: { code: 'BAD_REQUEST', message: 'Invalid URL parameters', details: { id: ['Invalid id'] } } },
                  fromAfterTo: {
                    summary: '`from` after `to`',
                    value: {
                      code: 'BAD_REQUEST',
                      message: 'Invalid query parameters',
                      details: { from: ['"from" must be on or before "to"'] },
                    },
                  },
                },
              },
            },
          },
          401: ref.response('Unauthorized'),
          404: notFound,
          500: ref.response('InternalError'),
        },
      },
    },

    '/contacts/{id}/settlement': {
      parameters: [ref.parameter('IdParam')],
      post: {
        tags: ['Contacts'],
        summary: "Mark several of a contact's shares paid or pending",
        description: [
          "Marks this contact's shares PAID (sets `settledAt` to now) or PENDING (clears `settledAt`), selected by id or by expense-date range. All or nothing, in one transaction.",
          '',
          '- Only the contact\'s shares change, never your own share. Spending figures (dashboard, insights) do not depend on status; only owed/settled totals move.',
          '- Shares that already have the requested status are skipped, so repeating a request is safe.',
          "- If any id is missing, another contact's, or another user's, nothing changes and the response is the same 404 in every case.",
          '- If the shares that would change differ from `expectedCount` / `expectedTotal` (someone changed them since they were shown), nothing changes: 409.',
          '- Single shares can also be settled with PATCH /expenses/{id}/split/participants/{participantId}.',
        ].join('\n'),
        operationId: 'settleContactShares',
        requestBody: {
          required: true,
          content: { 'application/json': { schema: ref.schema('SettlementInput'), examples: settlementExamples } },
        },
        responses: {
          200: {
            description: 'Applied. `updated` may be 0 (nothing to change).',
            content: { 'application/json': { schema: ref.schema('SettlementResponse'), examples: settlementResponses } },
          },
          400: {
            description: 'Invalid `id` or body',
            content: {
              'application/json': {
                schema: ref.schema('Error'),
                examples: {
                  selector: {
                    summary: 'Neither or both of participantIds and range',
                    value: { code: 'BAD_REQUEST', message: 'Provide exactly one of participantIds or range' },
                  },
                  missingExpected: {
                    summary: 'range without expectedCount / expectedTotal',
                    value: {
                      code: 'BAD_REQUEST',
                      message: 'Validation failed',
                      details: {
                        expectedCount: ['expectedCount is required with range'],
                        expectedTotal: ['expectedTotal is required with range'],
                      },
                    },
                  },
                  fromAfterTo: {
                    summary: '`range.from` after `range.to`',
                    value: { code: 'BAD_REQUEST', message: 'Validation failed', details: { range: ['"from" must be on or before "to"'] } },
                  },
                  status: {
                    summary: 'Unknown status',
                    value: { code: 'BAD_REQUEST', message: 'Validation failed', details: { status: ['status must be PENDING or PAID'] } },
                  },
                },
              },
            },
          },
          401: ref.response('Unauthorized'),
          404: {
            description: "The contact, or one of the shares, doesn't exist or isn't yours",
            content: {
              'application/json': {
                schema: ref.schema('Error'),
                examples: {
                  contact: { summary: 'Contact not found', value: { code: 'NOT_FOUND', message: 'Contact not found' } },
                  shares: {
                    summary: "A share id is missing, another contact's, or another user's",
                    value: { code: 'NOT_FOUND', message: 'One or more shares were not found for this contact' },
                  },
                },
              },
            },
          },
          409: errorResponse('The shares that would change differ from expectedCount / expectedTotal', {
            code: 'CONFLICT',
            message: 'These shares changed since you looked at them; refresh and try again',
          }),
          500: ref.response('InternalError'),
        },
      },
    },

    '/contacts/{id}': {
      parameters: [ref.parameter('IdParam')],
      patch: {
        tags: ['Contacts'],
        summary: 'Rename a contact',
        description: 'Renaming to a different casing of its own name is allowed.',
        operationId: 'updateContact',
        requestBody: body,
        responses: {
          200: contactResponse('Contact updated', { ...exampleContact, name: 'Rahul Kumar' }),
          400: errorResponse('Invalid `id`, validation failed, or body is not valid JSON', {
            code: 'BAD_REQUEST',
            message: 'Validation failed',
            details: { name: ['Name must be at most 100 characters'] },
          }),
          401: ref.response('Unauthorized'),
          404: notFound,
          409: duplicateName,
          500: ref.response('InternalError'),
        },
      },
      delete: {
        tags: ['Contacts'],
        summary: 'Delete a contact',
        description: 'Only a contact who is not on any split expense (pending or paid) can be deleted.',
        operationId: 'deleteContact',
        responses: {
          204: { description: 'Contact deleted' },
          400: invalidId,
          401: ref.response('Unauthorized'),
          404: notFound,
          409: errorResponse('The contact is a participant on one or more split expenses', {
            code: 'CONFLICT',
            message: 'Contact is part of split expenses; remove them from those splits first',
          }),
          500: ref.response('InternalError'),
        },
      },
    },
  },
};
