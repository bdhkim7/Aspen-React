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

function inquiryRecipients(senderEmail: string): string[] {
  if (senderEmail.toLowerCase() === E2E_SMOKE_EMAIL) {
    return [SES_SIMULATOR_RECIPIENT];
  }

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
  const to = inquiryRecipients(inquiry.email);
  const from =
    process.env.CONTACT_FROM_EMAIL ||
    (process.env.AWS_EXECUTION_ENV ? "aspenimaging20@gmail.com" : undefined);
  const region = process.env.AWS_REGION ?? process.env.AWS_DEFAULT_REGION ?? "us-east-1";
  const accessKeyId = process.env.AWS_ACCESS_KEY_ID;
  const secretAccessKey = process.env.AWS_SECRET_ACCESS_KEY;

  if (!from) {
    console.info("Contact inquiry received (CONTACT_FROM_EMAIL not configured)", inquiry);
    return;
  }

  const { SESClient, SendEmailCommand } = await import("@aws-sdk/client-ses");
  const client = new SESClient({
    region,
    ...(accessKeyId && secretAccessKey
      ? { credentials: { accessKeyId, secretAccessKey } }
      : {}),
  });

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
