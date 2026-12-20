import AuthScreen from "@/components/AuthScreen";
import { signInProps, type SignInProps } from "@/server/pages";

export const getServerSideProps = signInProps;

export default function SignInPage(props: SignInProps) {
  return <AuthScreen mode="sign-in" {...props} />;
}
