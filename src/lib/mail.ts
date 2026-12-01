export type ContactInquiry = {
  name: string;
  email: string;
  country: string;
  inquiry: string;
  message: string;
};

const ALWAYS_RECIPIENTS = ["bdhkim0@gmail.com", "monica@aspenimaging.com"];
const E2E_SMOKE_EMAIL = "e2e-smoke@aspenimaging.com";
const SES_SIMULATOR_RECIPIENT = "success@simulator.amazonses.com";

function configuredRecipients(): string[] {
  const configured = (process.env.CONTACT_TO_EMAIL ?? "sales@aspenimaging.com")
    .split(",")
    .map((address) => address.trim())
    .filter(Boolean);

  for (const recipient of ALWAYS_RECIPIENTS) {
    if (!configured.some((address) => address.toLowerCase() === recipient)) {
      configured.push(recipient);
    }
  }

  return configured;
}

export async function sendContactInquiry(inquiry: ContactInquiry): Promise<void> {
  const isSmokeTest = inquiry.email.toLowerCase() === E2E_SMOKE_EMAIL;
  const realRecipients = configuredRecipients();
  const to = isSmokeTest ? [SES_SIMULATOR_RECIPIENT] : realRecipients;
  const from =
    process.env.CONTACT_FROM_EMAIL ||
    (process.env.AWS_EXECUTION_ENV ? "aspenimaging20@gmail.com" : undefined);
  const region = process.env.AWS_REGION ?? process.env.AWS_DEFAULT_REGION ?? "us-east-1";

  if (!from) {
    console.info("Contact inquiry received (CONTACT_FROM_EMAIL not configured)", inquiry);
    return;
  }

  const {
    SESClient,
    SendEmailCommand,
    GetIdentityVerificationAttributesCommand,
  } = await import("@aws-sdk/client-ses");
  const client = new SESClient({ region });

  if (isSmokeTest) {
    const verification = await client.send(
      new GetIdentityVerificationAttributesCommand({
        Identities: realRecipients,
      }),
    );
    const attrs = verification.VerificationAttributes ?? {};
    const hasVerifiedRecipient = realRecipients.some(
      (addr) => attrs[addr]?.VerificationStatus === "Success",
    );
    if (!hasVerifiedRecipient) {
      throw new Error(
        `No verified SES recipient found among: ${realRecipients.join(", ")}`,
      );
    }
  }

  const body = [
    `Name: ${inquiry.name}`,
    `Email: ${inquiry.email}`,
    `Country: ${inquiry.country}`,
    `Inquiry: ${inquiry.inquiry}`,
    "",
    inquiry.message,
  ].join("\n");

  const message = {
    Subject: { Data: `Aspen Imaging inquiry: ${inquiry.inquiry}` },
    Body: { Text: { Data: body } },
  };

  const results = await Promise.allSettled(
    to.map((address) =>
      client.send(
        new SendEmailCommand({
          Source: from,
          Destination: { ToAddresses: [address] },
          ReplyToAddresses: [inquiry.email],
          Message: message,
        }),
      ),
    ),
  );

  results.forEach((result, index) => {
    if (result.status === "rejected") {
      console.error(`Failed to send contact inquiry to ${to[index]}`, result.reason);
    }
  });

  if (results.every((result) => result.status === "rejected")) {
    const firstRejected = results.find(
      (result): result is PromiseRejectedResult => result.status === "rejected",
    );
    throw firstRejected?.reason ?? new Error("Failed to send contact inquiry");
  }
}
