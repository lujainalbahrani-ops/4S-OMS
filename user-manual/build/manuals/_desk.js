"use strict";
/* Assembles a desktop (admin web app) manual from the shared chapter builders and one reader profile R.
   R = { id, folder, fileBase, roleLabel, osdName, footName, can:{...}, cover:{...}, navGroups, sidebarMarks, sidebarCounts,
         pendingTiles, bellLede, bellTypes, excel, landingText, aboutLede, aboutOrg, glossaryTopics } */
module.exports = (L, R) => {
  const common = require("../content/common")(L, R);
  const A = require("../content/modules-a")(L, R);
  const B = require("../content/modules-b")(L, R);
  const S = require("../content/support")(L, R);
  const c = R.can;

  const chapters = [
    common.gettingStarted(),
    common.workspace(),
    A.dashboard(),
    c.approvals && A.approvals(),
    A.fms(),
    A.drivers(),
    c.operations && A.operations(),
    B.assets(),
    B.devices(),
    B.sims(),
    B.offline(),
    B.consumption(),
    c.cancellation && B.cancellation(),
    c.wasl && B.wasl(),
    c.lookup && B.lookup(),
    S.help(),
  ].filter(Boolean);

  return {
    id: R.id, folder: R.folder, fileBase: R.fileBase, shots: R.shots, title: `4S-OMS · ${R.cover.issueTitle}`,
    osdName: R.osdName, footName: R.footName, backLine: R.footName, tocKicker: R.cover.issueTitle,
    cover: R.cover,
    front: [common.about()],
    chapters,
  };
};
