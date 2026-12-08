export const REPLAY_SUGGESTIONS = {
  "sku:m05:MAC-01": {
    selectedConceptIds: ["mac-and-cheese"],
    suggestions: [
      {
        conceptId: "mac-and-cheese",
        evidence: {
          field: "name",
          value: "Truffle Baked Mac and Cheese",
        },
        rationale:
          "Item name and description explicitly describe baked cavatappi pasta in cheddar and gruyere cheese sauce, matching the existing Mac and cheese concept.",
      },
    ],
    uncertainty: "low",
    missingConceptProposals: [],
    promptVersion: "replay-fixture-v1",
  },
  "sku:m05:CAV-01": {
    selectedConceptIds: ["mac-and-cheese"],
    suggestions: [
      {
        conceptId: "mac-and-cheese",
        evidence: {
          field: "description",
          value: "Cavatappi in cheddar sauce",
        },
        rationale:
          "Item describes baked cavatappi pasta in cheddar sauce, semantically matching the Mac and cheese concept even without the words 'mac' or 'cheese' in the title.",
      },
    ],
    uncertainty: "low",
    missingConceptProposals: [],
    promptVersion: "replay-fixture-v1",
  },
  "sku:m10:WINE-MAL-750": {
    selectedConceptIds: ["red-wine"],
    suggestions: [
      {
        conceptId: "red-wine",
        evidence: {
          field: "description",
          value: "Full-bodied Argentine red wine varietal Malbec with blackberry notes, 750 mL bottle",
        },
        rationale:
          "Input explicitly states 'red wine'; Malbec varietal concept is absent from the demo-v1 taxonomy, so assign existing parent Red wine and queue Malbec for taxonomy-owner review.",
      },
    ],
    uncertainty: "medium",
    missingConceptProposals: [
      {
        proposedLabel: "Malbec",
        proposedParentId: "red-wine",
        evidence: {
          field: "attributes.varietal",
          value: "Malbec",
        },
        rationale:
          "Malbec is a distinct red wine varietal parallel to Merlot and Cabernet Sauvignon, but is not present in demo-v1.",
      },
    ],
    promptVersion: "replay-fixture-v1",
  },
  "sku:m02:HS-001": {
    selectedConceptIds: [],
    suggestions: [],
    uncertainty: "high",
    abstainedReason:
      "Item name 'Chef's House Special' and description 'Ask server for tonight's featured market selection' provide no dish, protein, or beverage identity; abstaining rather than guessing.",
    missingConceptProposals: [],
    promptVersion: "replay-fixture-v1",
  },
};
